"""Request and import CAMS detailed statements on a single Linux server."""

from __future__ import annotations

import argparse
import fcntl
import imaplib
import imaplib
import json
import logging
import os
import re
import shutil
import stat
import sys
import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date, datetime, time as clock_time
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo

import requests
from casparser.types import CASData

from lib.jobs import JobError
from lib.supabase_rest import SupabaseRest
from tools import import_cas
from tools.cams import browser, mail
from tools.run_prod import check_service_key, parse_env_file

DEFAULT_ENV = import_cas.SCRIPTS_DIR / ".env.cams"
EMAIL = re.compile(r"[a-zA-Z0-9._+%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
DAY = 86400
logger = logging.getLogger("tools.cams")


def required(settings: dict[str, str], *keys: str) -> None:
    missing = [key for key in keys if not settings.get(key)]
    if missing:
        raise JobError("Set " + ", ".join(missing))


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
    required(settings, "CAMS_STATE_DIR", "CAMS_EMAIL", "CAMS_PDF_PASSWORD")
    settings.setdefault("CAMS_SENDER", "donotreply@camsonline.com")
    settings.setdefault("GMAIL_EMAIL", settings["CAMS_EMAIL"])
    for key in ("CAMS_EMAIL", "CAMS_SENDER", "GMAIL_EMAIL"):
        if not EMAIL.fullmatch(settings[key]):
            raise JobError(f"{key} must be an email address")
    return settings


@contextmanager
def locked_state(path: Path) -> Iterator[Path]:
    if not path.is_absolute():
        raise JobError("CAMS_STATE_DIR must be an absolute path")
    try:
        path.mkdir(mode=0o700, parents=True, exist_ok=True)
        info = path.stat()
        if info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise JobError("CAMS_STATE_DIR must be owned by the cron user with mode 700")
        lock = (path / "lock").open("a")
    except OSError:
        raise JobError("Cannot open CAMS_STATE_DIR. Check that the account running CAMS can write there.") from None
    with lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise JobError("Another CAMS command is already running") from None
        browser.expire(path)
        for abandoned in path.glob("statement-*"):
            if abandoned.is_dir() and not abandoned.is_symlink():
                shutil.rmtree(abandoned)
        yield path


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


@contextmanager
def mailbox(settings: dict[str, str], dry_run: bool) -> Iterator[mail.ImapMailbox | mail.ApiMailbox]:
    if settings.get("GMAIL_APP_PASSWORD"):
        try:
            server = mail.connect_imap(settings["GMAIL_EMAIL"], settings["GMAIL_APP_PASSWORD"].replace(" ", ""))
        except imaplib.IMAP4.error:
            raise JobError("Gmail IMAP sign-in failed. Check the Gmail address and app password.") from None
        except OSError:
            raise JobError("Could not connect to Gmail IMAP on port 993. Check network and TLS access.") from None
        with server:
            yield mail.ImapMailbox(server)
        return
    required(settings, "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN")
    with requests.Session() as session:
        with session.post(
            "https://oauth2.googleapis.com/token", timeout=mail.HTTP_TIMEOUT, allow_redirects=False,
            data={
                "client_id": settings["GMAIL_CLIENT_ID"], "client_secret": settings["GMAIL_CLIENT_SECRET"],
                "refresh_token": settings["GMAIL_REFRESH_TOKEN"], "grant_type": "refresh_token",
            },
        ) as response:
            if response.status_code != 200:
                raise JobError("Gmail OAuth refresh failed. Check the Gmail API credentials.")
            token = response.json()["access_token"]
        session.headers["Authorization"] = f"Bearer {token}"
        yield mail.ApiMailbox(session, dry_run=dry_run)


def period_date(value: str) -> date:
    for pattern in ("%d-%b-%Y", "%d-%m-%Y", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(value, pattern).date()
        except ValueError:
            continue
    raise JobError("CAMS statement has an unrecognized period")


def position_key(row: dict) -> str:
    fields = (row["portfolio_id"], row["folio"], row["scheme_code"] or row["scheme_name"].casefold())
    return sha256(json.dumps(fields).encode()).hexdigest()


def read_statements(letter: mail.Letter, path: Path, settings: dict[str, str]) -> list[CASData]:
    password = settings["CAMS_PDF_PASSWORD"]
    parsed = []
    for pdf in mail.statement_pdfs(letter.message, password):
        logger.info("Validating a statement PDF locally.")
        with TemporaryDirectory(prefix="statement-", dir=path) as directory:
            file = Path(directory) / "statement.pdf"
            file.write_bytes(pdf)
            data = import_cas.parse_statement(file, password)
        if data.investor_info.email.strip().casefold() != settings["CAMS_EMAIL"].casefold():
            raise JobError("CAMS statement email does not match the configured investor email")
        parsed.append(data)
    return parsed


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


def import_letter(
    letter: mail.Letter, box: mail.ImapMailbox | mail.ApiMailbox, path: Path, state: dict,
    settings: dict[str, str], db: SupabaseRest | None,
) -> int:
    if not mail.is_sender(letter.message, settings["CAMS_SENDER"]):
        logger.info("Skipped an email because its sender did not match.")
        return 0
    statements = read_statements(letter, path.parent, settings)
    if not statements:
        logger.info("No supported statement found in this email.")
        return 0
    logger.info("Validated %d statement PDF(s) from this email.", len(statements))
    if db is None:
        return len(statements)
    logger.info("Resolving the configured destination portfolio.")
    portfolio = resolve_portfolio(db, settings["CAMS_PORTFOLIO"])
    portfolio_id = str(portfolio["id"])
    owner = str(portfolio["owner_id"])
    end_dates = state.setdefault("position_dates", {})
    for index, data in enumerate(statements, start=1):
        logger.info("Preparing database changes for statement %d of %d.", index, len(statements))
        start = period_date(data.statement_period.from_).isoformat()
        end = period_date(data.statement_period.to).isoformat()
        holdings = import_cas._api_rows(db, "mf_holdings", owner_id=f"eq.{owner}", portfolio_id=f"eq.{portfolio_id}")
        transactions, positions, _ = import_cas.prepare_import(data, [portfolio], holdings, portfolio_id)
        import_cas.check_transaction_portfolios(db, owner, transactions)
        current_positions = [row for row in positions if end >= end_dates.get(position_key(row), "")]
        logger.info("Upserting %d transaction row(s) and reconciling %d holding(s).",
                    len(transactions), len(current_positions))
        if len(current_positions) < len(positions):
            logger.info("Kept %d holding(s) with newer closing balances.", len(positions) - len(current_positions))
        import_cas.write_rows(db, owner, transactions, current_positions)
        logger.info("Database writes finished for statement %d of %d.", index, len(statements))
        for row in current_positions:
            end_dates[position_key(row)] = end
        pending = state.get("pending")
        if pending and letter.received >= pending["sent"] and (start, end) == (pending["from"], pending["to"]):
            state.pop("pending")
            logger.info("Imported the statement for the pending request.")
            if letter.received - pending["sent"] >= 2 * DAY:
                print("CAMS alert: the matching statement arrived more than two days after the request.", file=sys.stderr)
        save_state(path, state)
    box.mark_processed(letter.id)
    logger.info("Applied the processed label in Gmail.")
    return len(statements)


def fetch_since(settings: dict[str, str], dry_run: bool) -> int:
    required(settings, "CAMS_MAIL_SINCE")
    if not settings.get("GMAIL_APP_PASSWORD"):
        required(settings, "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN")
    if not dry_run:
        required(settings, "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "CAMS_PORTFOLIO")
        check_service_key(settings["SUPABASE_SERVICE_ROLE_KEY"])
    try:
        since_date = date.fromisoformat(settings["CAMS_MAIL_SINCE"])
    except ValueError:
        raise JobError("Set CAMS_MAIL_SINCE to a valid date in YYYY-MM-DD format") from None
    return int(datetime.combine(since_date, clock_time.min, ZoneInfo("Asia/Kolkata")).timestamp())


def fetch(path: Path, state: dict, settings: dict[str, str], dry_run: bool, since: int) -> int:
    db = None if dry_run else SupabaseRest(settings["SUPABASE_URL"], settings["SUPABASE_SERVICE_ROLE_KEY"])
    count = 0
    candidates = 0
    failed = False
    logger.info("Checking Gmail via %s for unprocessed CAMS emails.",
                "IMAP" if settings.get("GMAIL_APP_PASSWORD") else "the Gmail API")
    with mailbox(settings, dry_run) as box:
        for candidates, letter in enumerate(box.letters(settings["CAMS_SENDER"], since), start=1):
            logger.info("Checking candidate email %d.", candidates)
            try:
                count += import_letter(letter, box, path, state, settings, db)
            except JobError as exc:
                failed = True
                print(f"CAMS email processing failed: {exc}", file=sys.stderr)
            except Exception:
                # Keep processing unrelated messages. Mail, parser and HTTP errors may include sensitive values.
                failed = True
                print("CAMS email processing failed. Its processed label was not set. Check the statement and server configuration.", file=sys.stderr)
    logger.info("Gmail check finished. Examined %d candidate email(s).", candidates)
    if failed:
        raise JobError("One or more CAMS emails could not be processed")
    return count


def issue_request(args: argparse.Namespace, path: Path, state: dict, settings: dict[str, str]) -> None:
    required(settings, "CAMS_PAN")
    if not args.dry_run:
        required(settings, "CAMS_CONFIRMATION_TEXT")
        if state.get("pending"):
            if time.time() - state["pending"]["sent"] < 2 * DAY:
                raise JobError("A CAMS request is already pending. Run fetch to check for delivery.")
            raise JobError("No matching CAMS statement was imported within two days. Review the pending request.")
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    try:
        start = date.fromisoformat(args.from_date or settings.get("CAMS_FROM_DATE") or date(today.year - 1, 1, 1).isoformat())
        end = date.fromisoformat(args.to_date or settings.get("CAMS_TO_DATE") or today.isoformat())
    except ValueError:
        raise JobError("Set the CAMS request dates in YYYY-MM-DD format") from None
    if not start <= end <= today:
        raise JobError("The CAMS date range must end on or before today and start on or before its end date")

    def remember_attempt() -> None:
        state["pending"] = {"from": start.isoformat(), "to": end.isoformat(), "sent": int(time.time())}
        save_state(path, state)

    browser.request_statement(path.parent, settings, start, end, args.dry_run, remember_attempt)
    print("CAMS form is ready. Dry run completed." if args.dry_run else "CAMS confirmed the statement request.")


def _is_overdue(pending: dict | None, dry_run: bool) -> bool:
    return bool(not dry_run and pending and time.time() - pending["sent"] >= 2 * DAY)


def _fetch_once(path: Path, state: dict, settings: dict[str, str], dry_run: bool, since: int) -> tuple[int, dict | None]:
    try:
        return fetch(path, state, settings, dry_run, since), state.get("pending")
    finally:
        if _is_overdue(state.get("pending"), dry_run):
            print("CAMS alert: no matching statement was imported within two days of request.", file=sys.stderr)


def execute(args: argparse.Namespace, path: Path, state: dict, settings: dict[str, str]) -> None:
    since = fetch_since(settings, args.dry_run) if args.command != "request" else 0
    if args.command != "fetch":
        issue_request(args, path, state, settings)
    if args.command == "request":
        return
    deadline = time.monotonic() + args.timeout
    count = 0
    while True:
        imported, pending = _fetch_once(path, state, settings, args.dry_run, since)
        count += imported
        if args.command == "fetch" or args.dry_run or not pending:
            if _is_overdue(pending, args.dry_run):
                raise JobError("CAMS request is overdue")
            print(f"CAMS statements {'validated' if args.dry_run else 'imported'}: {count}")
            return
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise JobError("CAMS polling timed out. The daily fetch will continue checking for delivery.")
        delay = min(args.poll_interval, remaining)
        logger.info("Statement still pending. Next Gmail check in %.0f seconds.", delay)
        time.sleep(delay)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env", type=Path, default=DEFAULT_ENV)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("request", "fetch", "run"):
        command = commands.add_parser(name)
        command.add_argument("--dry-run", action="store_true")
        if name != "fetch":
            command.add_argument("--from-date")
            command.add_argument("--to-date")
        if name == "run":
            command.add_argument("--timeout", type=int, default=3600)
            command.add_argument("--poll-interval", type=int, default=120)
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
            execute(args, path, state, settings)
    except JobError as exc:
        print(f"CAMS: {exc}", file=sys.stderr)
        return 1
    except imaplib.IMAP4.error:
        print("CAMS: Gmail IMAP stopped responding. Check the server connection.", file=sys.stderr)
        return 1
    except requests.RequestException:
        print("CAMS: an HTTPS request failed. Check the server network and the preceding CAMS progress line.", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"CAMS: unexpected {type(exc).__name__}. Check the preceding CAMS progress line.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(asctime)s CAMS %(message)s", "%Y-%m-%dT%H:%M:%S%z"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False
    sys.exit(main())
