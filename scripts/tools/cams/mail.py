"""Gmail access and bounded CAMS attachment handling."""

from __future__ import annotations

import base64
import imaplib
import io
import logging
import re
import ssl
import time
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from email.utils import getaddresses
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

import requests

from lib.archive import read_member
from lib.jobs import JobError
from tools.import_cas import MAX_PDF_BYTES

LABEL = "cams-cas-imported"
GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me"
MAX_MESSAGE = 2 * MAX_PDF_BYTES
HTTP_TIMEOUT = (10, 30)
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Letter:
    id: str
    received: float
    message: EmailMessage


def parse_letter(id_: str, received: float, raw: bytes) -> Letter:
    if len(raw) > MAX_MESSAGE:
        raise JobError("CAMS email exceeds the size limit")
    return Letter(id_, received, BytesParser(policy=policy.default).parsebytes(raw))


class ImapMailbox:
    def __init__(self, server: imaplib.IMAP4_SSL):
        self.server = server

    def call(self, command: str, *args: str) -> list:
        status, data = self.server.uid(command, *args)
        if status != "OK":
            raise JobError("Gmail rejected an IMAP operation")
        return data

    def letters(self, sender: str, since: int) -> Iterator[Letter]:
        # Read mail regardless of its Seen flag. BODY.PEEK preserves that flag.
        query = f'"in:anywhere -in:spam -in:trash from:{sender} -label:{LABEL} after:{since-1}"'
        result = self.call("SEARCH", "X-GM-RAW", query)
        for uid in (result[0] or b"").split():
            id_ = uid.decode("ascii")
            metadata = self.call("FETCH", id_, "(INTERNALDATE RFC822.SIZE)")[0]
            size = re.search(rb"RFC822.SIZE (\d+)", metadata or b"")
            received = imaplib.Internaldate2tuple(metadata or b"")
            if not size or not received or int(size[1]) > MAX_MESSAGE:
                raise JobError("CAMS email metadata is missing or exceeds the size limit")
            parts = self.call("FETCH", id_, "(BODY.PEEK[])")
            raw = next((part[1] for part in parts if isinstance(part, tuple)), None)
            if raw is None:
                raise JobError("Gmail did not return the CAMS email")
            yield parse_letter(id_, time.mktime(received), raw)

    def mark_processed(self, id_: str) -> None:
        self.call("STORE", id_, "+X-GM-LABELS", f"({LABEL})")


class ApiMailbox:
    def __init__(self, session: requests.Session, *, dry_run: bool):
        self.session = session
        self.dry_run = dry_run
        self.label: str | None = None

    def call(self, method: str, path: str, **kwargs) -> dict:
        with self.session.request(method, GMAIL + path, timeout=HTTP_TIMEOUT, allow_redirects=False, **kwargs) as response:
            if not response.ok or response.is_redirect:
                raise JobError(f"Gmail API operation failed (HTTP {response.status_code})")
            return response.json()

    def letters(self, sender: str, since: int) -> Iterator[Letter]:
        if self.label is None:
            labels = self.call("GET", "/labels").get("labels", [])
            self.label = next((label["id"] for label in labels if label["name"] == LABEL), None)
        params = {"q": f"from:{sender} -label:{LABEL} after:{since-1}"}
        ids: list[str] = []
        while True:
            page = self.call("GET", "/messages", params=params)
            ids.extend(entry["id"] for entry in page.get("messages", []))
            if "nextPageToken" not in page:
                break
            params["pageToken"] = page["nextPageToken"]
        # Snapshot the search before changing labels so pagination cannot skip messages.
        for id_ in reversed(ids):
            if not re.fullmatch(r"[a-zA-Z0-9_-]+", id_):
                raise JobError("Gmail returned an invalid message identifier")
            data = self.call("GET", f"/messages/{id_}", params={"format": "raw"})
            raw = data["raw"]
            if len(raw) > 4 * MAX_MESSAGE // 3 + 4:
                raise JobError("CAMS email exceeds the size limit")
            yield parse_letter(id_, int(data["internalDate"]) / 1000, base64.urlsafe_b64decode(raw + "==="))

    def mark_processed(self, id_: str) -> None:
        if self.dry_run:
            raise JobError("Dry run cannot label email")
        if self.label is None:
            self.label = self.call("POST", "/labels", json={"name": LABEL})["id"]
        self.call("POST", f"/messages/{id_}/modify", json={"addLabelIds": [self.label]})


def is_sender(message: EmailMessage, expected: str) -> bool:
    addresses = getaddresses(message.get_all("From", []))
    return len(addresses) == 1 and addresses[0][1].casefold() == expected.casefold()


def checked_url(url: str) -> str:
    parts = urlsplit(url)
    host = parts.hostname or ""
    if (
        parts.scheme != "https" or not (host == "camsonline.com" or host.endswith(".camsonline.com"))
        or parts.username is not None or parts.password is not None or parts.port not in (443, None)
        or "\\" in parts.netloc or any(ord(char) < 33 for char in url)
    ):
        raise JobError("CAMS download URL is outside the HTTPS CAMS allowlist")
    return url


class Links(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[str] = []
        self.href = ""
        self.label = ""

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.href = dict(attrs).get("href") or ""
            self.label = ""

    def handle_data(self, data):
        if self.href:
            self.label += data

    def handle_endtag(self, tag):
        if tag == "a" and self.href:
            if re.search(r"download|view (your )?statement|click here", self.label, re.I) or is_download_path(self.href):
                self.links.append(self.href)
            self.href = ""


def is_download_path(url: str) -> bool:
    path = urlsplit(url).path.casefold()
    return "download" in path or path.endswith((".pdf", ".zip"))


def download(url: str) -> bytes:
    with requests.Session() as session:
        session.headers["User-Agent"] = "portfolio-tracker-cams/1.0"
        for _ in range(6):
            checked_url(url)
            with session.get(url, allow_redirects=False, stream=True, timeout=HTTP_TIMEOUT) as response:
                if response.is_redirect:
                    url = urljoin(url, response.headers["Location"])
                    continue
                if response.status_code != 200:
                    raise JobError(f"CAMS download failed (HTTP {response.status_code})")
                content = bytearray()
                for chunk in response.iter_content(65536):
                    content.extend(chunk)
                    if len(content) > MAX_PDF_BYTES:
                        raise JobError("CAMS download exceeds the size limit")
                return bytes(content)
    raise JobError("CAMS download redirected too many times")


def pdfs_from_payload(payload: bytes, password: str) -> list[bytes]:
    if len(payload) > MAX_PDF_BYTES:
        raise JobError("CAMS attachment exceeds the size limit")
    if payload.startswith(b"%PDF-"):
        return [payload]
    if not zipfile.is_zipfile(io.BytesIO(payload)):
        raise JobError("CAMS attachment or download is not a PDF or ZIP")
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        members = [info for info in archive.infolist() if not info.is_dir() and info.filename.lower().endswith(".pdf")]
        if not members or len(members) > 20 or sum(info.file_size for info in members) > MAX_PDF_BYTES:
            raise JobError("CAMS ZIP has no PDFs or exceeds the extraction limit")
        pdfs: list[bytes] = []
        try:
            for info in members:
                # The sizes checked above come from the ZIP itself: count what really comes out.
                budget = MAX_PDF_BYTES - sum(len(pdf) for pdf in pdfs)
                pdfs.append(read_member(archive, info, budget, pwd=password.encode()))
        except zipfile.BadZipFile as e:
            raise JobError("CAMS ZIP is damaged or exceeds the extraction limit") from e
        if any(not pdf.startswith(b"%PDF-") for pdf in pdfs):
            raise JobError("CAMS ZIP contains an invalid PDF")
        return pdfs


def _candidate_download_urls(message: EmailMessage) -> set[str]:
    links = Links()
    for part in message.walk():
        content_type = part.get_content_type()
        if content_type == "text/html":
            links.feed(part.get_content())
        elif content_type == "text/plain":
            for line in part.get_content().splitlines():
                links.links.extend(
                    url.rstrip(".,;)") for url in re.findall(r'https?://[^\s<>"]+', line)
                    if "download" in line.casefold() or is_download_path(url)
                )
    allowed = set()
    for link in links.links:
        try:
            allowed.add(checked_url(link))
        except (JobError, ValueError):
            continue
    return allowed


def statement_pdfs(message: EmailMessage, password: str) -> Iterator[bytes]:
    attachments = [
        part for part in message.walk()
        if (part.get_filename() or "").lower().endswith((".pdf", ".zip"))
        or part.get_content_type() in {"application/pdf", "application/zip", "application/x-zip-compressed"}
    ]
    if attachments:
        logger.info("Reading %d PDF or ZIP attachment(s).", len(attachments))
        for part in attachments:
            yield from pdfs_from_payload(part.get_payload(decode=True) or b"", password)
        return
    allowed = _candidate_download_urls(message)
    if len(allowed) > 1:
        raise JobError("CAMS email contains multiple candidate download links")
    for url in allowed:
        logger.info("Downloading the statement from a CAMS link.")
        yield from pdfs_from_payload(download(url), password)


def connect_imap(email: str, password: str) -> imaplib.IMAP4_SSL:
    context = ssl.create_default_context(ssl.Purpose.SERVER_AUTH)
    context.verify_mode = ssl.CERT_REQUIRED
    context.check_hostname = True
    server = imaplib.IMAP4_SSL("imap.gmail.com", 993, ssl_context=context, timeout=30)
    try:
        # Gmail's All Mail folder name is localized; discover it by its special-use flag.
        server.login(email, password)
        status, folders = server.list()
        for folder in folders or []:
            if status == "OK" and folder and re.search(rb"\\All(?=[ )])", folder):
                name = folder.split(b") ", 1)[1].split(b" ", 1)[1].decode("ascii")
                if server.select(name)[0] == "OK":
                    return server
        raise JobError("Could not select Gmail All Mail")
    except Exception:
        try:
            server.logout()
        except (OSError, imaplib.IMAP4.error):
            pass
        raise
