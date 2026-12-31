"""Mailbox, state-directory and statement helpers shared by the CAMS CLI and the app's sync job."""

from __future__ import annotations

import fcntl
import imaplib
import logging
import os
import re
import shutil
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from casparser.types import CASData

from lib.jobs import JobError
from tools import import_cas
from tools.cams import browser, mail

PAN = re.compile(r"[A-Z]{5}\d{4}[A-Z]", re.ASCII)
logger = logging.getLogger("tools.cams")


def required(settings: dict[str, str], *keys: str) -> None:
    missing = [key for key in keys if not settings.get(key)]
    if missing:
        raise JobError("Set " + ", ".join(missing))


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


@contextmanager
def mailbox(settings: dict[str, str]) -> Iterator[mail.ImapMailbox]:
    try:
        server = mail.connect_imap(settings["GMAIL_EMAIL"], settings["GMAIL_APP_PASSWORD"].replace(" ", ""))
    except imaplib.IMAP4.error:
        raise JobError("Gmail IMAP sign-in failed. Check the Gmail address and app password.") from None
    except OSError:
        raise JobError("Could not connect to Gmail IMAP on port 993. Check network and TLS access.") from None
    with server:
        yield mail.ImapMailbox(server)


def period_date(value: str) -> date:
    for pattern in ("%d-%b-%Y", "%d-%m-%Y", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(value, pattern).date()
        except ValueError:
            continue
    raise JobError("CAMS statement has an unrecognized period")


def printed_pans(data: CASData) -> set[str]:
    pans = {(folio.PAN or "").strip().upper() for folio in data.folios}
    return {pan for pan in pans if PAN.fullmatch(pan)}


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
