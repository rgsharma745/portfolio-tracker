"""Request CAMS detailed statements from the terminal and import them directly.

It follows the same rules as the app's sync (tools/cams/sync.py), which stores a preview instead.
"""

from __future__ import annotations

import argparse
import imaplib
import json
import logging
import os
import stat
import sys
import time
from datetime import UTC, date, datetime
from hashlib import sha256
from pathlib import Path

from casparser.types import CASData

from lib.jobs import JobError, today_ist
from lib.supabase_rest import SupabaseRest
from tools import import_cas
from tools.cams import browser, mail
from tools.cams.statements import PAN, locked_state, mailbox, period_date, required
from tools.cams.sync import (
    CHECK_LIMIT, EMAIL, OVERDUE, Investor, find_statement, load_investors, profile_directory, saved_investors,
)
from tools.run_prod import check_service_key, parse_env_file

DEFAULT_ENV = import_cas.SCRIPTS_DIR / ".env.cams"
logger = logging.getLogger("tools.cams")


def load_config(path: Path) -> dict[str, str]:
    if not path.is_absolute():
        raise JobError("--env must be an absolute path")
    try:
        info = path.stat()
        if not stat.S_ISREG(info.st_mode):
            raise JobError("The --env path must point to a regular file")
        if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
            raise JobError("The .env file must be owned by the cron user and have mode 600")
        config = path.read_text()
    except FileNotFoundError:
        raise JobError("Configuration file not found. Pass --env with its absolute path.") from None
    except OSError:
        raise JobError("Cannot read the configuration file. Check access for the account running CAMS.") from None
    settings = parse_env_file(config, keys=None)
    required(settings, "CAMS_STATE_DIR")
    return settings


def configured_investors(settings: dict[str, str], db: SupabaseRest | None = None) -> dict[str, Investor]:
    """The investors saved in the app. While there are none, the same CAMS_INVESTORS list as the
    app's sync, or one investor from the CAMS_* settings."""
    saved = saved_investors(db, settings) if db else None
    if saved or settings.get("CAMS_INVESTORS"):
        investors = saved[1] if saved else load_investors(settings)
        for investor in investors.values():
            investor.settings["CAMS_SLOW_MO_MS"] = settings.get("CAMS_SLOW_MO_MS", "")
        return investors
    required(settings, "CAMS_EMAIL", "CAMS_PDF_PASSWORD")
    own = {
        **settings,
        "CAMS_SENDER": settings.get("CAMS_SENDER") or "donotreply@camsonline.com",
        "GMAIL_EMAIL": settings.get("GMAIL_EMAIL") or settings["CAMS_EMAIL"],
        "CAMS_PAN": settings.get("CAMS_PAN", "").upper(),
    }
    for key in ("CAMS_EMAIL", "CAMS_SENDER", "GMAIL_EMAIL"):
        if not EMAIL.fullmatch(own[key]):
            raise JobError(f"{key} must be an email address")
    if own["CAMS_PAN"] and not PAN.fullmatch(own["CAMS_PAN"]):
        raise JobError("CAMS_PAN is not a valid PAN")
    return {"default": Investor("default", "investor 1", own)}


def save_state(path: Path, state: dict) -> None:
    temporary = path.with_suffix(".tmp")
    with temporary.open("w") as file:
        json.dump(state, file)
        file.flush()
        os.fsync(file.fileno())
    temporary.replace(path)
    fd = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def position_key(row: dict) -> str:
    fields = (row["portfolio_id"], row["folio"], row["scheme_code"] or row["scheme_name"].casefold())
    return sha256(json.dumps(fields).encode()).hexdigest()


def resolve_portfolio(db: SupabaseRest, selector: str) -> dict:
    portfolios = import_cas._api_rows(db, "portfolios", is_active="eq.true")
    for portfolio in portfolios:
        if str(portfolio["id"]) == selector:
            return portfolio

    matches = [portfolio for portfolio in portfolios if portfolio["name"] == selector]
    if len(matches) > 1:
        raise JobError("CAMS_PORTFOLIO matches multiple active portfolios. Set it to the destination portfolio ID.")
    if not matches:
        raise JobError("CAMS_PORTFOLIO must match an active portfolio name or ID")
    return matches[0]


def import_statement(
    data: CASData, path: Path, state: dict, settings: dict[str, str], db: SupabaseRest,
) -> None:
    logger.info("Resolving the configured destination portfolio.")
    portfolio = resolve_portfolio(db, settings["CAMS_PORTFOLIO"])
    portfolio_id = str(portfolio["id"])
    owner = str(portfolio["owner_id"])
    end_dates = state.setdefault("position_dates", {})
    end = period_date(data.statement_period.to).isoformat()
    holdings = import_cas._api_rows(db, "mf_holdings", owner_id=f"eq.{owner}", portfolio_id=f"eq.{portfolio_id}")
    transactions, positions, _ = import_cas.prepare_import(data, [portfolio], holdings, portfolio_id)
    if not positions:
        raise JobError("The statement has no mutual funds")
    import_cas.check_transaction_portfolios(db, owner, transactions)
    current_positions = [row for row in positions if end >= end_dates.get(position_key(row), "")]
    logger.info("Upserting %d transaction row(s) and reconciling %d holding(s).",
                len(transactions), len(current_positions))
    if len(current_positions) < len(positions):
        logger.info("Kept %d holding(s) with newer closing balances.", len(positions) - len(current_positions))
    import_cas.write_rows(db, owner, transactions, current_positions)
    logger.info("Database writes finished.")
    for row in current_positions:
        end_dates[position_key(row)] = end
    save_state(path, state)


def forget(path: Path, state: dict, investor: Investor) -> None:
    if state.get("pending", {}).pop(investor.id, None):
        save_state(path, state)


def fetch(path: Path, state: dict, investor: Investor, db: SupabaseRest | None) -> bool:
    """Looks once for the requested statement. Returns whether it arrived; `db` is None in a dry run."""
    pending = state["pending"][investor.id]
    overdue = time.time() - pending["sent"] > OVERDUE.total_seconds()
    row = {
        "from_date": pending["from"], "to_date": pending["to"],
        "requested_at": datetime.fromtimestamp(pending["sent"], UTC).isoformat(),
    }
    logger.info("Checking Gmail for the statement of %s.", investor.label)
    with mailbox(investor.settings, dry_run=db is None) as box:
        found = find_statement(row, investor, box, path.parent)
        if found is None:
            # Only after looking: a late email still counts, however old the request is.
            if db is not None and overdue:
                forget(path, state, investor)
                raise JobError("No matching statement arrived within two days. Request it again.")
            return False
        letter, data = found
        if db is None:
            logger.info("The statement is valid. Nothing was imported.")
            return True
        try:
            import_statement(data, path, state, investor.settings, db)
        except Exception:
            investor.seen.discard(letter.id)  # Not saved: read it again on the next pass.
            if overdue:
                forget(path, state, investor)  # Or it would block new requests forever.
            raise
        forget(path, state, investor)
        try:
            box.mark_processed(letter.id)
        except (JobError, OSError, imaplib.IMAP4.error):
            logger.warning("The statement is imported, but its Gmail label could not be set.")
    return True


def request(args: argparse.Namespace, path: Path, state: dict, investor: Investor) -> None:
    settings = investor.settings
    if not args.dry_run:
        required(settings, "CAMS_CONFIRMATION_TEXT")
    today = today_ist()
    try:
        start = date.fromisoformat(args.from_date or settings.get("CAMS_FROM_DATE") or date(today.year - 1, 1, 1).isoformat())
        end = date.fromisoformat(args.to_date or settings.get("CAMS_TO_DATE") or today.isoformat())
    except ValueError:
        raise JobError("Set the CAMS request dates in YYYY-MM-DD format") from None
    if not start <= end <= today:
        raise JobError("The CAMS date range must end on or before today and start on or before its end date")
    if args.command == "run":
        # It reads the email next, so a wrong mail password should surface before CAMS is asked.
        with mailbox(settings, dry_run=True):
            logger.info("Gmail sign-in works.")

    def remember_attempt() -> None:
        # Recorded first: whatever happens after the click, this command never sends it again.
        state.setdefault("pending", {})[investor.id] = {
            "from": start.isoformat(), "to": end.isoformat(), "sent": int(time.time()),
        }
        save_state(path, state)

    logger.info("Requesting a statement for %s.", investor.label)
    try:
        browser.request_statement(
            profile_directory(path.parent, investor), settings, start, end, args.dry_run, remember_attempt,
        )
    except Exception:
        if not args.dry_run:
            forget(path, state, investor)  # Ends here, as in the app: no email is awaited.
        raise
    logger.info("The CAMS form is ready. Nothing was submitted." if args.dry_run else "CAMS confirmed the request.")


def report(investor: Investor, exc: Exception) -> None:
    # Mail, parser and HTTP errors may hold private values.
    detail = str(exc) if isinstance(exc, JobError) else f"stopped unexpectedly ({type(exc).__name__})"
    print(f"CAMS failed for {investor.label}: {detail}", file=sys.stderr)


def check_awaited(
    path: Path, state: dict, waiting: list[Investor], db: SupabaseRest | None, last: bool
) -> tuple[list[Investor], bool]:
    """Looks once for each statement. Returns who still waits, and False if any check failed."""
    still = []
    succeeded = True
    for investor in waiting:
        try:
            if not fetch(path, state, investor, db):
                still.append(investor)
        except (OSError, imaplib.IMAP4.error) as exc:
            logger.warning("Could not finish checking mail for %s (%s).", investor.label, type(exc).__name__)
            still.append(investor)
            succeeded &= not last
        except Exception as exc:  # noqa: BLE001 - one investor's trouble must not stop the others
            report(investor, exc)
            succeeded = False
    return still, succeeded


def poll(
    args: argparse.Namespace, path: Path, state: dict, investors: list[Investor], db: SupabaseRest | None
) -> bool:
    """Checks for every awaited statement until all have arrived or the time is up."""
    deadline = time.monotonic() + args.timeout
    delay = args.poll_interval
    succeeded = True
    waiting = [investor for investor in investors if investor.id in state.get("pending", {})]
    if not waiting:
        logger.info("No CAMS statement is awaited.")
    while waiting:
        remaining = deadline - time.monotonic()
        last = args.command == "fetch" or args.dry_run or remaining <= 0
        waiting, checked = check_awaited(path, state, waiting, db, last)
        succeeded &= checked
        if not waiting:
            break
        if last:
            logger.info("%d statement(s) still awaited. Run fetch later to check again.", len(waiting))
            break
        pause = min(delay, remaining)
        delay = min(delay * 2, CHECK_LIMIT)
        logger.info("%d statement(s) not here yet. Next check in %.0f seconds.", len(waiting), pause)
        time.sleep(pause)
    return succeeded


def request_all(args: argparse.Namespace, path: Path, state: dict, investors: list[Investor]) -> bool:
    """Requests a statement for everyone not already awaiting one. Returns False if any failed."""
    succeeded = True
    for investor in investors:
        if not args.dry_run and investor.id in state.get("pending", {}):
            logger.info("A statement for %s is already awaited, so CAMS is not asked again.", investor.label)
            continue
        try:
            request(args, path, state, investor)
        except Exception as exc:  # noqa: BLE001 - one investor's trouble must not stop the others
            report(investor, exc)
            succeeded = False
    return succeeded


def execute(args: argparse.Namespace, path: Path, state: dict, settings: dict[str, str]) -> bool:
    db = None
    if settings.get("SUPABASE_URL") and settings.get("SUPABASE_SERVICE_ROLE_KEY"):
        check_service_key(settings["SUPABASE_SERVICE_ROLE_KEY"])
        db = SupabaseRest(settings["SUPABASE_URL"], settings["SUPABASE_SERVICE_ROLE_KEY"])
    investors = list(configured_investors(settings, db).values())
    if args.investor:
        investors = [investor for investor in investors if investor.id == args.investor]
        if not investors:
            raise JobError("--investor must be the id of a configured investor")
    if "sent" in (state.get("pending") or {}):  # Written before several investors were supported.
        state["pending"] = {investors[0].id: state["pending"]}
    if args.command != "request" and not args.dry_run:
        required(settings, "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY")
        for investor in investors:
            if not investor.settings.get("CAMS_PORTFOLIO"):
                raise JobError(f"Choose the portfolio of {investor.label}: Settings › Connections, or CAMS_PORTFOLIO")
    succeeded = True
    if args.command != "fetch":
        succeeded = request_all(args, path, state, investors)
    if args.command != "request":
        # Without a client, fetch only validates: a dry run must never import or label.
        succeeded &= poll(args, path, state, investors, None if args.dry_run else db)
    return succeeded


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env", type=Path, default=DEFAULT_ENV)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("request", "fetch", "run"):
        command = commands.add_parser(name)
        command.add_argument("--dry-run", action="store_true")
        command.add_argument("--investor", help="only the investor with this id")
        if name != "fetch":
            command.add_argument("--from-date")
            command.add_argument("--to-date")
        if name == "run":
            command.add_argument("--timeout", type=int, default=600, help="seconds to wait for emails")
            command.add_argument("--poll-interval", type=int, default=60,
                                 help="seconds until the second Gmail check; the wait then doubles")
    args = parser.parse_args()
    args.timeout = getattr(args, "timeout", 0)
    args.poll_interval = getattr(args, "poll_interval", 1)
    os.umask(0o077)
    try:
        if args.timeout < 0 or args.poll_interval <= 0:
            raise JobError("Set a nonnegative polling timeout and a positive polling interval")
        logger.info("Starting CAMS %s%s.", args.command, " (dry run)" if args.dry_run else "")
        settings = load_config(args.env)
        with locked_state(Path(settings["CAMS_STATE_DIR"])) as directory:
            path = directory / "state.json"
            try:
                state = json.loads(path.read_text()) if path.exists() else {}
            except (OSError, ValueError):
                raise JobError("Could not read state.json in CAMS_STATE_DIR. Check permissions and valid JSON.") from None
            if not isinstance(state, dict):
                raise JobError("state.json in CAMS_STATE_DIR must contain a JSON object")
            return 0 if execute(args, path, state, settings) else 1
    except JobError as exc:
        print(f"CAMS: {exc}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"CAMS: unexpected {type(exc).__name__}. Check the preceding CAMS progress line.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(asctime)s CAMS %(message)s", "%Y-%m-%dT%H:%M:%S%z"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False
    sys.exit(main())
