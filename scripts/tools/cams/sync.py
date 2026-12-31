"""Run the CAMS syncs queued by the app: request each statement once, then prepare a preview.

Run from scripts/: python -m tools.cams.sync [--dry-run]
Holdings are never written here. The parsed statement is stored in `cams_syncs` for the owner to
review and import in the app. The investors come from Settings > Connections in the app, or from
CAMS_INVESTORS while none is saved there. Everything host-specific comes from the environment, so
GitHub Actions and a Linux server run the same command (tools/cams/README.md).

This repository's Actions logs are public: print step names, investor positions ("investor 1") and counts only.
What CAMS itself says is logged on a server and kept to `cams_syncs.message` on GitHub.
"""

from __future__ import annotations

import argparse
import imaplib
import json
import logging
import math
import os
import re
import sys
import time
from collections import Counter
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
from uuid import UUID

import requests
from casparser.types import CASData

from lib.jobs import IST, JobError, service_client, today_ist
from lib.supabase_rest import SupabaseRest
from tools import import_cas
from tools.cams import browser, mail
from tools.cams.statements import PAN, locked_state, mailbox, period_date, printed_pans, read_statements, required
from tools.run_prod import SetupError, check_service_key

INVESTOR_ID = re.compile(r"[A-Za-z0-9_-]{1,32}")
EMAIL = re.compile(r"[a-zA-Z0-9._+%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
REQUIRED_FIELDS = ("id", "email", "pdf_password", "gmail_app_password")
OPTIONAL_FIELDS = ("pan", "gmail_email", "portfolio")
"""`portfolio` is for the CLI only: the app chooses one per request."""
SHARED_SETTINGS = ("CAMS_BROWSER", "CAMS_CONFIRMATION_TEXT")
OVERDUE = timedelta(days=2)
CHECK_LIMIT = 30 * 60
"""The wait between Gmail checks doubles up to this many seconds."""
QUEUE_INTERVAL = 60
"""Seconds between looks for newly queued requests, however long the wait for an email is."""
WAITING = "CAMS has not emailed the statement yet."
logger = logging.getLogger("tools.cams")


@dataclass
class Investor:
    id: str
    label: str
    """Names the investor in the public logs by position, never by id."""
    settings: dict[str, str]
    seen: set[str] = field(default_factory=set)
    """Emails already examined in this run."""


def check_entry_fields(entry: Any, where: str) -> None:
    if not isinstance(entry, dict):
        raise JobError(f"{where} must be an object")
    for key in (*REQUIRED_FIELDS, *OPTIONAL_FIELDS):
        value = entry.get(key, "" if key in OPTIONAL_FIELDS else None)
        # A control character would also end a masking command early (mask_secrets).
        if not isinstance(value, str) or not (value or key in OPTIONAL_FIELDS) or not value.isprintable():
            raise JobError(f"{where} needs a valid {key}")


def investor_settings(entry: dict[str, str], where: str, environ: Mapping[str, str]) -> dict[str, str]:
    gmail = entry.get("gmail_email") or entry["email"]
    pan = entry.get("pan", "").upper()
    if not EMAIL.fullmatch(entry["email"]) or not EMAIL.fullmatch(gmail) or (pan and not PAN.fullmatch(pan)):
        raise JobError(f"{where} has an invalid email or PAN")
    sender = environ.get("CAMS_SENDER") or "donotreply@camsonline.com"
    if not EMAIL.fullmatch(sender):
        raise JobError("CAMS_SENDER must be an email address")
    return {
        **{key: environ[key] for key in SHARED_SETTINGS if environ.get(key)},
        "CAMS_SENDER": sender,
        "CAMS_EMAIL": entry["email"], "CAMS_PAN": pan, "CAMS_PDF_PASSWORD": entry["pdf_password"],
        "GMAIL_EMAIL": gmail, "GMAIL_APP_PASSWORD": entry["gmail_app_password"],
        "CAMS_PORTFOLIO": entry.get("portfolio", ""),
    }


def load_investors(environ: Mapping[str, str]) -> dict[str, Investor]:
    try:
        entries = json.loads(environ.get("CAMS_INVESTORS") or "")
    except ValueError:
        raise JobError("CAMS_INVESTORS must be a JSON list") from None
    if not isinstance(entries, list) or not entries:
        raise JobError("CAMS_INVESTORS must be a JSON list with at least one investor")
    return build_investors(entries, "CAMS_INVESTORS entry", environ)


def build_investors(entries: list[Any], source: str, environ: Mapping[str, str]) -> dict[str, Investor]:
    investors: dict[str, Investor] = {}
    for position, entry in enumerate(entries, 1):
        where = f"{source} {position}"
        check_entry_fields(entry, where)
        if not INVESTOR_ID.fullmatch(entry["id"]) or entry["id"] in investors:
            raise JobError(f"{where} needs a unique id of letters, digits, - or _")
        settings = investor_settings(entry, where, environ)
        investors[entry["id"]] = Investor(entry["id"], f"investor {position}", settings)
    emails = Counter(investor.settings["CAMS_EMAIL"].lower() for investor in investors.values())
    for investor in investors.values():
        # Only the PAN tells apart the statements of investors who share an email.
        if not investor.settings["CAMS_PAN"] and emails[investor.settings["CAMS_EMAIL"].lower()] > 1:
            raise JobError(f"{investor.label} needs a pan because another investor has the same email")
    return investors


def saved_investors(db: SupabaseRest, environ: Mapping[str, str]) -> tuple[str, dict[str, Investor]] | None:
    """The owner and the investors saved in Settings > Connections, or None while there are none."""
    response = db.rpc("cams_job_settings", {})
    if response.status_code == 404:  # The database does not have migration 0057 yet.
        return None
    if response.status_code != 200:
        raise JobError(f"Could not read the CAMS investors saved in the app (HTTP {response.status_code})")
    rows = response.json()
    if not rows:
        return None
    owners = {str(row["owner_id"]) for row in rows}
    if len(owners) > 1:
        raise JobError("More than one login has saved CAMS investors")
    entries = [
        {
            "id": row["investor"], "email": row["email"], "gmail_email": row["gmail_email"] or "",
            "pan": row["pan"] or "", "pdf_password": row["pdf_password"],
            "gmail_app_password": row["gmail_app_password"], "portfolio": row["portfolio_id"] or "",
        }
        for row in rows
    ]
    investors = build_investors(entries, "Saved investor", environ)
    for row in rows:
        investors[row["investor"]].settings["CAMS_CONFIRMATION_TEXT"] = row["confirmation_text"]
    return owners.pop(), investors


def mask_secrets(investors: dict[str, Investor]) -> None:
    """Keeps every private value out of GitHub's public logs."""
    keys = ("CAMS_EMAIL", "CAMS_PAN", "CAMS_PDF_PASSWORD", "GMAIL_EMAIL", "GMAIL_APP_PASSWORD")
    for investor in investors.values():
        for key in keys:
            if value := investor.settings[key]:
                print("::add-mask::" + value.replace("%", "%25"), flush=True)


class Queue:
    """The owner's `cams_syncs` rows for one runner (`github` or `server`), chosen per request in
    the app. Every write names the request it belongs to."""

    def __init__(self, db: SupabaseRest, owner: str, runner: str):
        self.db = db
        self.owner = owner
        self.runner = runner

    def rows(self, status: str) -> list[dict[str, Any]]:
        return import_cas._api_rows(
            self.db, "cams_syncs", owner_id=f"eq.{self.owner}", status=f"eq.{status}",
            runner=f"eq.{self.runner}",
            select="id,investor,portfolio_id,request_id,method,from_date,to_date,requested_at,started_at,message",
        )

    def update(self, row: dict[str, Any], expected: str, **values: Any) -> bool:
        """False if the owner has since started another request or the status moved on."""
        response = self.db.update(
            "cams_syncs", values, id=f"eq.{row['id']}", owner_id=f"eq.{self.owner}",
            request_id=f"eq.{row['request_id']}", status=f"eq.{expected}", select="id",
        )
        if response.status_code != 200:
            raise JobError(f"Could not update the sync (HTTP {response.status_code})")
        return bool(response.json())


class Backoff:
    """When to look for each awaited email next: the wait doubles after every check. It is kept in
    the state directory, because cron starts a new run on the server every minute. Check again in
    the app changes `started_at`, which starts over with a check at once."""

    def __init__(self, state: Path, first: float):
        self.path = state / "gmail-checks.json"
        self.first = first
        try:
            saved = json.loads(self.path.read_text())
        except (OSError, ValueError):
            saved = {}
        self.checks: dict[str, dict[str, Any]] = saved if isinstance(saved, dict) else {}

    def _check(self, row: dict[str, Any]) -> dict[str, Any] | None:
        check = self.checks.get(row["request_id"])
        return check if check and check["started_at"] == row["started_at"] else None

    def wait(self, row: dict[str, Any]) -> float:
        """Seconds until the next check; 0 if it was never checked."""
        check = self._check(row)
        if check is None:
            return 0
        # Never longer than the delay itself, even if the clock was set back.
        return min(max(check["next"] - time.time(), 0), check["delay"])

    def checked(self, row: dict[str, Any]) -> None:
        check = self._check(row)
        delay = min(check["delay"] * 2, CHECK_LIMIT) if check else self.first
        self.checks[row["request_id"]] = {
            "started_at": row["started_at"], "delay": delay, "next": time.time() + delay,
        }

    def save(self, waiting: list[dict[str, Any]]) -> None:
        """Keeps only the requests still awaited."""
        ids = {row["request_id"] for row in waiting}
        self.checks = {key: check for key, check in self.checks.items() if key in ids}
        temporary = self.path.with_suffix(".tmp")
        temporary.write_text(json.dumps(self.checks))
        temporary.replace(self.path)


def submit_request(queue: Queue, row: dict[str, Any], investor: Investor | None, state: Path) -> bool:
    """Asks CAMS for one queued statement. Returns False if it failed."""
    if not queue.update(row, "queued", status="requesting"):
        return True
    status = "requesting"
    message = None
    logger.info("Requesting a statement for %s.", label_of(investor))

    def before_submit() -> None:
        nonlocal status
        # Recorded first: whatever happens after the click, this request is never sent again.
        now = datetime.now(UTC).isoformat()
        if not queue.update(row, "requesting", status="waiting", requested_at=now):
            raise JobError("The sync was replaced by a newer one")
        status = "waiting"

    try:
        if investor is None:
            raise JobError("This investor is not set up. Add it in Settings › Connections")
        required(investor.settings, "CAMS_CONFIRMATION_TEXT")
        # A wrong mail password should surface before CAMS is asked for anything.
        with mailbox(investor.settings, dry_run=True):
            logger.info("Gmail sign-in works.")
        directory = profile_directory(state, investor)
        browser.request_statement(
            directory, investor.settings, date.fromisoformat(row["from_date"]),
            date.fromisoformat(row["to_date"]), False, before_submit,
        )
        logger.info("CAMS confirmed the request.")
        return True
    except browser.Unconfirmed as exc:
        # GitHub's logs are public, and the text is from CAMS: only the owner's row gets it there.
        public = "CAMS did not confirm the request. The app shows what it said."
        fail(queue, row, investor, status, str(exc), log=public if queue.runner == "github" else None)
        return False
    except JobError as exc:
        message = str(exc)
    except Exception as exc:  # noqa: BLE001 - details may hold private values
        message = f"The CAMS request stopped unexpectedly ({type(exc).__name__})."
    fail(queue, row, investor, status, message)
    return False


def profile_directory(state: Path, investor: Investor) -> Path:
    directory = state / f"investor-{investor.id}"
    directory.mkdir(mode=0o700, exist_ok=True)
    browser.expire(directory)
    return directory


def label_of(investor: Investor | None) -> str:
    return investor.label if investor else "an investor that is not set up"


def fail(queue: Queue, row: dict[str, Any], investor: Investor | None, status: str, message: str,
         log: str | None = None) -> None:
    """`log` replaces the message in the log when that must stay private."""
    logger.error("Sync failed for %s: %s", label_of(investor), log or message)
    queue.update(row, status, status="failed", message=message, preview=None)


def mismatch(data: CASData, row: dict[str, Any], investor: Investor) -> str | None:
    """Why a parsed statement is not the one this sync asked for."""
    printed = printed_pans(data)
    pan = investor.settings["CAMS_PAN"]
    if pan and printed and pan not in printed:
        return "it belongs to another PAN"
    if len(printed) > 1:
        # Everything goes into one portfolio, so another person's folios must not come along.
        return "it covers more than one PAN" + ("" if pan else ", so set this investor's PAN")
    period = (period_date(data.statement_period.from_), period_date(data.statement_period.to))
    if period != (date.fromisoformat(row["from_date"]), date.fromisoformat(row["to_date"])):
        return "it covers another period"
    return None


def build_preview(db: SupabaseRest, owner: str, row: dict[str, Any], data: CASData) -> dict[str, Any]:
    portfolio_id = str(row["portfolio_id"])
    portfolios = import_cas._api_rows(
        db, "portfolios", id=f"eq.{portfolio_id}", owner_id=f"eq.{owner}", is_active="eq.true"
    )
    if not portfolios:
        raise JobError("The portfolio is no longer active")
    holdings = import_cas._api_rows(
        db, "mf_holdings", owner_id=f"eq.{owner}", portfolio_id=f"eq.{portfolio_id}"
    )
    transactions, positions, _ = import_cas.prepare_import(data, portfolios, holdings, portfolio_id)
    if not positions:
        raise JobError("The statement has no mutual funds")
    import_cas.check_transaction_portfolios(db, owner, transactions)
    if left_out := import_cas.stamp_duties_left_out(data, transactions):
        logger.info("%d stamp duty line(s) not matched to a purchase.", left_out)
    if mismatches := import_cas.cost_mismatches(transactions, positions):
        logger.info("%d position(s) whose purchases do not add up to the reported cost.", mismatches)
    saved = {str(holding["id"]): holding for holding in holdings}
    for position in positions:
        current = saved.get(position.get("id", ""))
        # Shown beside the new values in the review; the import ignores them.
        position["current_units"] = str(Decimal(str(current["units"]))) if current else None
        position["current_invested"] = str(Decimal(str(current["invested"]))) if current else None
    return {"transactions": transactions, "holdings": positions}


def matching_statement(
    letter: mail.Letter, row: dict[str, Any], investor: Investor, state: Path
) -> tuple[CASData | None, str]:
    """The statement in the email that this sync asked for, or None and the reason."""
    reason = "it has no statement PDF"
    try:
        for data in read_statements(letter, state, investor.settings):
            problem = mismatch(data, row, investor)
            if problem is None:
                return data, ""
            reason = problem
    except requests.RequestException:
        investor.seen.discard(letter.id)
        raise
    except JobError as exc:
        reason = str(exc)
    except Exception as exc:  # noqa: BLE001 - parser errors may quote the statement
        reason = f"it could not be read ({type(exc).__name__})"
    return None, reason


def emailed_since(row: dict[str, Any]) -> int:
    """The earliest time this sync's email can have arrived. The owner may fill in the CAMS form
    before starting a manual sync, but a statement is never sent before its last day."""
    if row.get("method") == "manual":  # The command line has only its own requests.
        return int(datetime.combine(date.fromisoformat(row["to_date"]), datetime.min.time(), IST).timestamp())
    return int(datetime.fromisoformat(row["requested_at"]).timestamp())


def find_statement(
    row: dict[str, Any], investor: Investor, box: mail.ImapMailbox | mail.ApiMailbox, state: Path,
    skipped: Callable[[str], object] = lambda _reason: None,
) -> tuple[mail.Letter, CASData] | None:
    """`skipped` is told why an email from CAMS was not the awaited one."""
    since = emailed_since(row)
    for letter in box.letters(investor.settings["CAMS_SENDER"], since):
        if letter.id in investor.seen or letter.received < since:
            continue
        investor.seen.add(letter.id)
        if not mail.is_sender(letter.message, investor.settings["CAMS_SENDER"]):
            continue
        data, reason = matching_statement(letter, row, investor, state)
        if data is not None:
            return letter, data
        logger.warning("Skipped a CAMS email for %s: %s", investor.label, reason)
        skipped(reason)
    return None


def check_mail(queue: Queue, row: dict[str, Any], investor: Investor | None, state: Path) -> bool:
    """Looks once for a requested statement. Returns False if the sync failed."""
    if investor is None:
        fail(queue, row, investor, "waiting", "This investor is not set up. Add it in Settings › Connections")
        return False
    found = None

    def skipped(reason: str) -> None:
        # Shown in the app, where the owner can see that the dates or the password need correcting.
        queue.update(row, "waiting", message=f"A CAMS email was skipped: {reason.rstrip('.')}. Still waiting.")

    try:
        with mailbox(investor.settings, dry_run=False) as box:
            found = find_statement(row, investor, box, state, skipped)
            if found is None:
                # Only after looking: a late email still counts, however old the request is.
                if datetime.now(UTC) - datetime.fromisoformat(row["requested_at"]) > OVERDUE:
                    fail(queue, row, investor, "waiting", "No matching statement arrived within two days. Sync again.")
                    return False
                return True
            letter, data = found
            try:
                preview = build_preview(queue.db, queue.owner, row, data)
            except JobError as exc:
                fail(queue, row, investor, "waiting", str(exc))
                return False
            if not queue.update(row, "waiting", status="ready", message=None, preview=preview):
                logger.info("The sync was replaced by a newer one.")
                return True
            logger.info("Statement ready for review: %d position(s), %d transaction(s).",
                        len(preview["holdings"]), len(preview["transactions"]))
            try:
                box.mark_processed(letter.id)
            except (JobError, OSError, imaplib.IMAP4.error):
                logger.warning("The statement is saved, but its Gmail label could not be set.")
            return True
    except (JobError, OSError, imaplib.IMAP4.error) as exc:
        if found is not None:
            investor.seen.discard(found[0].id)  # Not saved: read it again on the next pass.
        detail = str(exc) if isinstance(exc, JobError) else type(exc).__name__
        logger.warning("Could not finish checking mail for %s (%s).", investor.label, detail)
        return True


def check_awaited(
    queue: Queue, awaited: list[dict[str, Any]], investors: dict[str, Investor], state: Path, backoff: Backoff
) -> bool:
    """Looks once for each statement. Returns False if any sync failed."""
    if awaited:
        logger.info("Checking Gmail for %d awaited statement(s).", len(awaited))
    succeeded = True
    for row in awaited:
        succeeded &= check_mail(queue, row, investors.get(row["investor"]), state)
        backoff.checked(row)
    return succeeded


def leave_waiting(queue: Queue, waiting: list[dict[str, Any]]) -> None:
    """Tells the owner that this run ended before the statements arrived."""
    for row in waiting:
        queue.update(row, "waiting", message=row["message"] or WAITING)
    logger.info("%d statement(s) still awaited. Check again later from the app.", len(waiting))


def run(queue: Queue, investors: dict[str, Investor], state: Path, timeout: float, interval: float) -> bool:
    deadline = time.monotonic() + timeout
    backoff = Backoff(state, interval)
    succeeded = True
    announce = True
    while True:
        # GitHub runs only on demand, so its last look must not be skipped. The server's cron goes on.
        final = queue.runner == "github" and time.monotonic() >= deadline
        # Awaited emails first: a rerun picks up a late statement without asking CAMS again.
        awaited = [row for row in queue.rows("waiting") if final or backoff.wait(row) <= 0]
        succeeded &= check_awaited(queue, awaited, investors, state, backoff)
        requested = queue.rows("queued")
        for row in requested:
            succeeded &= submit_request(queue, row, investors.get(row["investor"]), state)
        waiting = queue.rows("waiting")
        backoff.save(waiting)
        if not waiting:
            logger.info("No CAMS sync is waiting.")
            return succeeded
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            leave_waiting(queue, waiting)
            return succeeded
        # A request just sent has no check yet: its email needs a moment too.
        next_check = min(backoff.wait(row) or interval for row in waiting)
        if queue.runner == "github":
            next_check = min(next_check, remaining)
        if announce or awaited or requested:
            logger.info(
                "%d statement(s) not here yet. Next check in %d seconds; this run stops waiting in %d minute(s).",
                len(waiting), math.ceil(next_check), math.ceil(remaining / 60))
            announce = False
        time.sleep(min(next_check, remaining, max(interval, QUEUE_INTERVAL)))


def dry_run(investors: dict[str, Investor], state: Path) -> None:
    today = today_ist()
    for investor in investors.values():
        logger.info("Dry run for %s.", investor.label)
        with mailbox(investor.settings, dry_run=True):
            logger.info("Gmail sign-in works.")
        browser.request_statement(
            profile_directory(state, investor), investor.settings,
            date(today.year - 1, 1, 1), today, True, lambda: None,
        )
        logger.info("The CAMS form is ready. Nothing was submitted.")


@contextmanager
def state_directory(environ: Mapping[str, str]) -> Iterator[Path]:
    """CAMS_STATE_DIR keeps the browser profile on a server; otherwise nothing outlives the run."""
    if configured := environ.get("CAMS_STATE_DIR"):
        with locked_state(Path(configured)) as path:
            yield path
        return
    with TemporaryDirectory(prefix="cams-") as path:
        yield Path(path)


def database(environ: Mapping[str, str]) -> SupabaseRest:
    check_service_key(environ.get("SUPABASE_SERVICE_ROLE_KEY", ""))
    return service_client()


def configured(environ: Mapping[str, str]) -> tuple[str, dict[str, Investor]]:
    """The owner's ID and the investors: saved in the app, else from the older settings."""
    # The older settings alone are enough for a dry run.
    if environ.get("SUPABASE_URL") or not environ.get("CAMS_INVESTORS"):
        if saved := saved_investors(database(environ), environ):
            return saved
        if not environ.get("CAMS_INVESTORS"):
            raise JobError("Add a CAMS investor in Settings › Connections")
    return environ.get("CAMS_OWNER_ID", ""), load_investors(environ)


def execute(args: argparse.Namespace, environ: Mapping[str, str]) -> bool:
    owner, investors = configured(environ)
    if environ.get("GITHUB_ACTIONS") == "true":
        mask_secrets(investors)
    with state_directory(environ) as state:
        if args.dry_run:
            dry_run(investors, state)
            return True
        try:
            owner = str(UUID(owner))
        except ValueError:
            raise JobError("CAMS_OWNER_ID must be the owner's Supabase user ID") from None
        runner = "github" if environ.get("GITHUB_ACTIONS") == "true" else "server"
        logger.info("Working on syncs for: %s.", runner)
        return run(Queue(database(environ), owner, runner), investors, state, args.timeout, args.poll_interval)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--dry-run", action="store_true", help="test Gmail and the CAMS form; submit nothing")
    parser.add_argument("--timeout", type=int, default=600, help="seconds to wait for emails")
    parser.add_argument("--poll-interval", type=int, default=60,
                        help="seconds until the second Gmail check; the wait then doubles, up to 30 minutes")
    args = parser.parse_args(argv)
    os.umask(0o077)
    try:
        if args.timeout < 0 or args.poll_interval <= 0:
            raise JobError("Set a nonnegative timeout and a positive poll interval")
        return 0 if execute(args, os.environ) else 1
    except (JobError, SetupError) as exc:
        print(f"CAMS sync: {exc}", file=sys.stderr)
    except Exception as exc:  # noqa: BLE001 - a traceback could print private values
        print(f"CAMS sync: unexpected {type(exc).__name__}. See the preceding step.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(asctime)s CAMS %(message)s", "%Y-%m-%dT%H:%M:%S%z"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False
    sys.exit(main())
