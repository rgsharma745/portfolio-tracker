"""Offline tests for CAMS mail delivery and overlapping statements."""

import imaplib
import ssl
from argparse import Namespace
from datetime import date, datetime
from email.message import EmailMessage
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock, call
from zipfile import ZIP_DEFLATED, ZipFile

import pytest

from lib.jobs import JobError
from tools import import_cas
from tools.cams import mail
from tools.cams.__main__ import DAY, import_letter, issue_request, load_config, locked_state, mailbox
from tests.test_import_cas import PORTFOLIOS, scheme, statement, transaction

PDF = b"%PDF-1.7\nexample"
SENDER = "donotreply@camsonline.com"
SETTINGS = {"CAMS_SENDER": SENDER, "CAMS_EMAIL": "sample@example.com",
            "CAMS_PDF_PASSWORD": "samplePassword", "CAMS_PORTFOLIO": "Me"}


def email() -> EmailMessage:
    message = EmailMessage()
    message["From"] = f"CAMS <{SENDER}>"
    message.set_content("Your CAMS statement is ready.")
    return message


@pytest.mark.parametrize("zipped", [False, True])
def test_reads_pdf_and_zip_without_extracting_paths(zipped):
    message = email()
    if zipped:
        output = BytesIO()
        with ZipFile(output, "w") as archive:
            archive.writestr("../../sample.pdf", PDF)
        payload, extension = output.getvalue(), "zip"
    else:
        payload, extension = PDF, "pdf"
    message.add_attachment(payload, maintype="application", subtype=extension, filename=f"sample.{extension}")
    assert list(mail.statement_pdfs(message, "samplePassword")) == [PDF]



def test_zip_with_understated_sizes_is_refused():
    output = BytesIO()
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr("sample.pdf", PDF + b"0" * 100_000)
    raw = bytearray(output.getvalue())
    # Claim a tiny uncompressed size in both headers; the real data is far larger.
    for signature, offset in ((b"PK\x03\x04", 22), (b"PK\x01\x02", 24)):
        start = raw.find(signature) + offset
        raw[start : start + 4] = (len(PDF)).to_bytes(4, "little")
    with pytest.raises(JobError, match="damaged or exceeds"):
        mail.pdfs_from_payload(bytes(raw), "samplePassword")

def test_link_selection_ignores_non_cams_hosts(monkeypatch):
    message = email()
    message.add_alternative(
        '<a href="https://camsonline.com.example.com/download">Download</a>'
        '<a href="https://statements.camsonline.com/token">Download your statement</a>',
        subtype="html",
    )
    download = Mock(return_value=PDF)
    monkeypatch.setattr(mail, "download", download)
    assert list(mail.statement_pdfs(message, "samplePassword")) == [PDF]
    download.assert_called_once_with("https://statements.camsonline.com/token")


def test_redirect_rechecks_allowlist(monkeypatch):
    response = Mock(is_redirect=True, headers={"Location": "https://example.com/statement.pdf"})
    session = MagicMock()
    session.__enter__.return_value = session
    session.get.return_value.__enter__.return_value = response
    monkeypatch.setattr(mail.requests, "Session", lambda: session)
    with pytest.raises(JobError, match="allowlist"):
        mail.download("https://camsonline.com/download")
    session.get.assert_called_once()


def test_gmail_imap_requires_certificate_and_hostname_verification(monkeypatch):
    connect = Mock(side_effect=ssl.SSLCertVerificationError("untrusted certificate"))
    monkeypatch.setattr(mail.imaplib, "IMAP4_SSL", connect)

    with pytest.raises(ssl.SSLCertVerificationError):
        mail.connect_imap("sample@example.com", "dummy")

    assert connect.call_count == 1
    args, kwargs = connect.call_args
    assert args == ("imap.gmail.com", 993)
    context = kwargs["ssl_context"]
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname is True


def test_imap_uses_peek_and_labels_by_uid():
    server = Mock()
    server.uid.side_effect = [
        ("OK", [b"17"]),
        ("OK", [b'17 (INTERNALDATE "02-Jan-2025 10:10:00 +0530" RFC822.SIZE 1024)']),
        ("OK", [(b"header", email().as_bytes()), b")"]),
        ("OK", [None]),
    ]
    box = mail.ImapMailbox(server)
    letter, = box.letters(SENDER, 0)
    assert letter.received == datetime.fromisoformat("2025-01-02T10:10:00+05:30").timestamp()
    assert server.uid.call_args.args == ("FETCH", "17", "(BODY.PEEK[])")
    box.mark_processed(letter.id)
    assert server.uid.call_args.args == ("STORE", "17", "+X-GM-LABELS", f"({mail.LABEL})")


@pytest.mark.parametrize("delay", [1, 2 * DAY + 1])
def test_older_range_preserves_identical_rows_without_rolling_back_holding(monkeypatch, tmp_path, capsys, delay):
    identical = transaction()
    prior = transaction()
    prior.date = date(2024, 12, 31)
    older = statement(("folio-1", [scheme(close="10", transactions=[prior, identical, identical])]))
    newer = statement(("folio-1", [scheme(close="30", transactions=[identical, identical])]))
    older.statement_period = SimpleNamespace(from_="31-Dec-2024", to="02-Jan-2025")
    newer.statement_period = SimpleNamespace(from_="01-Jan-2025", to="31-Jan-2025")
    parsed = iter([[newer], [older]])
    monkeypatch.setattr("tools.cams.__main__.read_statements", lambda *_: next(parsed))
    monkeypatch.setattr(import_cas, "_api_rows", lambda _db, table, **_filters: PORTFOLIOS if table == "portfolios" else [])
    monkeypatch.setattr(import_cas, "check_transaction_portfolios", Mock())
    write = Mock()
    monkeypatch.setattr(import_cas, "write_rows", write)
    box = Mock()
    letter = mail.Letter("id", 2 + delay, email())
    path = tmp_path / "state.json"
    state = {"pending": {"from": "2025-01-01", "to": "2025-01-31", "sent": 2}}
    import_letter(letter, box, path, state, SETTINGS, Mock())
    assert "pending" not in state
    assert ("more than two days" in capsys.readouterr().err) == (delay >= 2 * DAY)
    import_letter(letter, box, path, state, SETTINGS, Mock())
    first, second = [call.args[2:] for call in write.call_args_list]
    assert first[1][0]["units"] == "30"
    assert second[1] == []
    newer_keys = {row["source_key"] for row in first[0]}
    older_keys = {row["source_key"] for row in second[0]}
    assert len(newer_keys) == 2
    assert len(older_keys) == 3
    assert newer_keys < older_keys


def test_label_follows_successful_writes_and_dry_run_never_writes(monkeypatch, tmp_path, caplog):
    data = statement(("folio-1", [scheme()]))
    data.statement_period = SimpleNamespace(from_="01-Jan-2025", to="31-Jan-2025")
    monkeypatch.setattr("tools.cams.__main__.read_statements", lambda *_: [data])
    monkeypatch.setattr(import_cas, "_api_rows", lambda _db, table, **_filters: PORTFOLIOS if table == "portfolios" else [])
    monkeypatch.setattr(import_cas, "check_transaction_portfolios", Mock())
    write = Mock(side_effect=JobError("database failed"))
    monkeypatch.setattr(import_cas, "write_rows", write)
    box = Mock()
    letter = mail.Letter("id", 3, email())
    path = tmp_path / "state.json"
    with caplog.at_level("INFO", logger="tools.cams"):
        assert import_letter(letter, box, path, {}, SETTINGS, None) == 1
    assert caplog.messages == ["Validated 1 statement PDF(s) from this email."]
    caplog.clear()
    write.assert_not_called()
    with pytest.raises(JobError, match="database failed"):
        import_letter(letter, box, path, {}, SETTINGS, Mock())
    box.mark_processed.assert_not_called()
    assert not path.exists()
    write.side_effect = None
    def assert_saved(_):
        assert path.exists()
        write.assert_called()

    box.mark_processed.side_effect = assert_saved
    with caplog.at_level("INFO", logger="tools.cams"):
        import_letter(letter, box, path, {}, SETTINGS, Mock())
    box.mark_processed.assert_called_once_with("id")
    assert "Upserting 1 transaction row(s) and reconciling 1 holding(s)." in caplog.messages
    assert caplog.messages[-2:] == [
        "Database writes finished for statement 1 of 1.",
        "Applied the processed label in Gmail.",
    ]
    assert SETTINGS["CAMS_EMAIL"] not in caplog.text
    assert SETTINGS["CAMS_PDF_PASSWORD"] not in caplog.text


def test_gmail_api_snapshots_pages_before_labeling(monkeypatch):
    from base64 import urlsafe_b64encode

    box = mail.ApiMailbox(Mock(), dry_run=False)
    raw = urlsafe_b64encode(email().as_bytes()).decode()
    api = Mock(side_effect=[
        {"labels": [{"name": mail.LABEL, "id": "Label_1"}]},
        {"messages": [{"id": "new"}], "nextPageToken": "next"},
        {"messages": [{"id": "old"}]},
        {"raw": raw, "internalDate": "1000"},
        {},
        {"raw": raw, "internalDate": "2000"},
    ])
    monkeypatch.setattr(box, "call", api)
    letters = box.letters(SENDER, 0)
    old = next(letters)
    assert old.id == "old"
    assert [call.args[1] for call in api.call_args_list] == [
        "/labels", "/messages", "/messages", "/messages/old"
    ]
    box.mark_processed(old.id)
    api.assert_called_with("POST", "/messages/old/modify", json={"addLabelIds": ["Label_1"]})
    assert next(letters).id == "new"


def test_confirmation_matches_the_complete_message_with_dynamic_values():
    from tools.cams.browser import confirmation_pattern

    pattern = confirmation_pattern(
        "Your CAS-CAMS + KFintech will be sent to your registered email id {email}. "
        "Your reference number is {reference}.",
        "investor+cas@example.com",
    )
    message = "Your CAS-CAMS + KFintech will be sent to your registered email id {}.\nYour reference number is {}."
    assert pattern.fullmatch(message.format("investor+cas@example.com", "ABC-12345"))
    assert pattern.fullmatch(message.format("xxxxxx@example.com", "0099123"))
    assert pattern.fullmatch(message.format("******@example.com", "0099123"))
    assert not pattern.fullmatch(message.format("someone@example.com", "ABC-12345"))
    assert not pattern.fullmatch(message.format("xxxxxx@example.net", "0099123"))
    assert not pattern.fullmatch(message.format("investor+cas@example.com", ""))
    assert not pattern.fullmatch("We are unable to process your request at this time. Please try again later.")


@pytest.mark.parametrize("selector", ["p1", "Me"])
def test_import_targets_the_selected_portfolio_in_a_multi_owner_database(monkeypatch, tmp_path, selector):
    data = statement(("folio-1", [scheme()]))
    data.statement_period = SimpleNamespace(from_="01-Jan-2025", to="31-Jan-2025")
    monkeypatch.setattr("tools.cams.__main__.read_statements", lambda *_: [data])
    other = {"id": "other-id", "owner_id": "another-owner", "name": "Sample", "is_active": True}
    rows = Mock(side_effect=[[other, *PORTFOLIOS], []])
    monkeypatch.setattr(import_cas, "_api_rows", rows)
    check = Mock()
    write = Mock()
    monkeypatch.setattr(import_cas, "check_transaction_portfolios", check)
    monkeypatch.setattr(import_cas, "write_rows", write)
    db = Mock()
    box = Mock()

    letter = mail.Letter("id", 3, email())
    settings = {**SETTINGS, "CAMS_PORTFOLIO": selector}
    assert import_letter(letter, box, tmp_path / "state.json", {}, settings, db) == 1
    assert rows.call_args_list == [
        call(db, "portfolios", is_active="eq.true"),
        call(db, "mf_holdings", owner_id="eq.owner", portfolio_id="eq.p1"),
    ]
    assert check.call_args.args[:2] == (db, "owner")
    assert write.call_args.args[2][0]["portfolio_id"] == "p1"
    assert write.call_args.args[3][0]["portfolio_id"] == "p1"
    box.mark_processed.assert_called_once_with("id")


def test_ambiguous_portfolio_name_stops_before_any_writes(monkeypatch, tmp_path):
    monkeypatch.setattr("tools.cams.__main__.read_statements", lambda *_: [statement(("folio-1", [scheme()]))])
    other = {**PORTFOLIOS[0], "id": "other-id", "owner_id": "another-owner"}
    rows = Mock(return_value=[other, *PORTFOLIOS])
    monkeypatch.setattr(import_cas, "_api_rows", rows)
    write = Mock()
    monkeypatch.setattr(import_cas, "write_rows", write)
    db = Mock()
    box = Mock()

    letter = mail.Letter("id", 3, email())
    with pytest.raises(JobError, match="matches multiple active portfolios"):
        import_letter(letter, box, tmp_path / "state.json", {}, SETTINGS, db)
    rows.assert_called_once_with(db, "portfolios", is_active="eq.true")
    write.assert_not_called()
    box.mark_processed.assert_not_called()


@pytest.mark.parametrize("line", ["", "CAMS_PAN=\n"])
def test_a_request_works_without_a_pan(monkeypatch, tmp_path, line):
    env = tmp_path / ".env"
    env.write_text(f"CAMS_STATE_DIR={tmp_path}\nCAMS_EMAIL=sample@example.com\n"
                   f"CAMS_PDF_PASSWORD=samplePassword\nCAMS_CONFIRMATION_TEXT=Sent\n{line}")
    env.chmod(0o600)
    settings = load_config(env)
    request = Mock()
    monkeypatch.setattr("tools.cams.__main__.browser.request_statement", request)
    issue_request(Namespace(from_date=None, to_date=None, dry_run=False), tmp_path / "state.json", {}, settings)
    request.assert_called_once()
    assert request.call_args.args[1]["CAMS_PAN"] == ""


@pytest.mark.parametrize("pan", ["", "ABCDE1234F"])
@pytest.mark.parametrize("dry_run", [True, False])
def test_a_statement_with_several_pans_is_never_imported(monkeypatch, tmp_path, pan, dry_run):
    data = statement(("folio-1", [scheme()]), ("folio-2", [scheme()]))
    data.folios[0].PAN, data.folios[1].PAN = "ABCDE1234F", "FGHIJ5678K"
    monkeypatch.setattr("tools.cams.__main__.read_statements", lambda *_: [data])
    write = Mock()
    monkeypatch.setattr(import_cas, "write_rows", write)
    box = Mock()
    with pytest.raises(JobError, match="more than one PAN") as error:
        import_letter(mail.Letter("id", 3, email()), box, tmp_path / "state.json", {},
                      {**SETTINGS, "CAMS_PAN": pan}, None if dry_run else Mock())
    assert "ABCDE1234F" not in str(error.value)
    write.assert_not_called()
    box.mark_processed.assert_not_called()


def test_startup_reports_a_missing_env_and_an_unusable_state_directory(tmp_path):
    with pytest.raises(JobError, match="Configuration file not found"):
        load_config(tmp_path / ".env")
    state = tmp_path / "state"
    state.touch()
    with pytest.raises(JobError, match="Cannot open CAMS_STATE_DIR"):
        locked_state(state).__enter__()


def test_gmail_sign_in_reports_a_safe_error(monkeypatch):
    connect = Mock(side_effect=imaplib.IMAP4.error("private mailbox response"))
    monkeypatch.setattr(mail, "connect_imap", connect)
    settings = {**SETTINGS, "GMAIL_EMAIL": "sample@example.com", "GMAIL_APP_PASSWORD": "dummy"}
    with pytest.raises(JobError, match="Gmail IMAP sign-in failed") as error:
        mailbox(settings, dry_run=True).__enter__()
    assert "private mailbox response" not in str(error.value)


@pytest.mark.parametrize("mode", ["chromium-headless", "chromium", "chrome"])
def test_browser_startup_retry(mode, tmp_path, monkeypatch, caplog):
    from tools.cams import browser

    monkeypatch.setattr(browser.platform, "system", lambda: "Darwin")
    sleep = Mock()
    monkeypatch.setattr(browser.time, "sleep", sleep)
    playwright = Mock()
    launch = playwright.chromium.launch_persistent_context
    context = Mock()
    launch.side_effect = [TimeoutError("private details"), context]
    delay, channel = browser._validate_browser_settings({"CAMS_BROWSER": mode})
    assert browser._launch_context(playwright, tmp_path, channel, delay, OSError, TimeoutError) is context
    sleep.assert_called_once_with(2)
    assert launch.call_count == 2
    for attempt in launch.call_args_list:
        assert attempt.kwargs["headless"] is (mode == "chromium-headless")
        assert attempt.kwargs["channel"] == (None if mode == "chromium-headless" else mode)
        assert attempt.kwargs["timeout"] == 30_000
    assert "timed out" in caplog.text
    assert "private details" not in caplog.text


@pytest.mark.parametrize("failure, attempts", [("executable not found", 1), ("crashed", 2)])
def test_browser_startup_stops(failure, attempts, tmp_path, monkeypatch):
    from tools.cams import browser

    monkeypatch.setattr(browser.time, "sleep", Mock())
    playwright = Mock()
    launch = playwright.chromium.launch_persistent_context
    launch.side_effect = OSError(failure)
    with pytest.raises(JobError):
        browser._launch_context(playwright, tmp_path, "chromium-headless", 0, OSError, TimeoutError)
    assert launch.call_count == attempts
