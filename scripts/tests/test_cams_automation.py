"""Offline tests for CAMS mail delivery and overlapping statements."""

import imaplib
import json
import ssl
from argparse import Namespace
from contextlib import contextmanager, nullcontext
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
from tools.cams import __main__ as cli
from tools.cams.__main__ import configured_investors, execute, import_statement, load_config, locked_state, mailbox
from tools.cams.sync import load_investors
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


@pytest.fixture
def database(monkeypatch):
    monkeypatch.setattr(import_cas, "_api_rows", lambda _db, table, **_filters: PORTFOLIOS if table == "portfolios" else [])
    monkeypatch.setattr(import_cas, "check_transaction_portfolios", Mock())
    write = Mock()
    monkeypatch.setattr(import_cas, "write_rows", write)
    return write


def test_older_range_preserves_identical_rows_without_rolling_back_holding(database, tmp_path):
    identical = transaction()
    prior = transaction()
    prior.date = date(2024, 12, 31)
    older = statement(("folio-1", [scheme(close="10", transactions=[prior, identical, identical])]))
    newer = statement(("folio-1", [scheme(close="30", transactions=[identical, identical])]))
    older.statement_period = SimpleNamespace(from_="31-Dec-2024", to="02-Jan-2025")
    newer.statement_period = SimpleNamespace(from_="01-Jan-2025", to="31-Jan-2025")
    state = {}
    for data in (newer, older):
        import_statement(data, tmp_path / "state.json", state, SETTINGS, Mock())
    first, second = [call.args[2:] for call in database.call_args_list]
    assert first[1][0]["units"] == "30"
    assert second[1] == []
    newer_keys = {row["source_key"] for row in first[0]}
    older_keys = {row["source_key"] for row in second[0]}
    assert len(newer_keys) == 2
    assert len(older_keys) == 3
    assert newer_keys < older_keys


ENTRY = {"id": "one", "email": "sample@example.com", "pan": "ABCDE1234F", "pdf_password": "samplePassword",
         "gmail_app_password": "sampleApp", "portfolio": "Me"}
OTHER = {**ENTRY, "id": "two", "email": "other@example.com", "pan": "FGHIJ5678K"}
PERIOD = {"from": "2025-01-01", "to": "2025-01-31"}


@pytest.fixture
def world(monkeypatch, tmp_path, database):
    """The command with CAMS, Gmail and the database replaced; time passes only while it sleeps."""
    clock = SimpleNamespace(now=1_800_000_000.0)
    monkeypatch.setattr(cli, "time", SimpleNamespace(
        time=lambda: clock.now, monotonic=lambda: clock.now,
        sleep=lambda seconds: setattr(clock, "now", clock.now + seconds)))
    monkeypatch.setattr(cli, "today_ist", lambda: date(2025, 1, 31))
    monkeypatch.setattr(cli, "check_service_key", Mock())
    saved = Mock(return_value=None)
    monkeypatch.setattr(cli, "saved_investors", saved)
    data = statement(("folio-1", [scheme()]))
    data.statement_period = SimpleNamespace(from_="01-Jan-2025", to="31-Jan-2025")
    box = Mock()
    box.letters.side_effect = lambda *_: [mail.Letter("new", int(clock.now), email())]
    mailbox = Mock(side_effect=lambda *_args, **_kwargs: nullcontext(box))
    monkeypatch.setattr(cli, "mailbox", mailbox)
    read = Mock(return_value=[data])
    monkeypatch.setattr("tools.cams.sync.read_statements", read)

    def submit(_directory, _settings, _start, _end, dry_run, before_submit):
        if not dry_run:
            before_submit()

    form = Mock(side_effect=submit)
    monkeypatch.setattr(cli.browser, "request_statement", form)
    state = {}

    def run(command="run", entries=(ENTRY,), dry_run=False, investor=None, timeout=120):
        settings = {"CAMS_INVESTORS": json.dumps(entries), "CAMS_CONFIRMATION_TEXT": "Sent",
                    "SUPABASE_URL": "http://127.0.0.1:54321", "SUPABASE_SERVICE_ROLE_KEY": "dummy"}
        args = Namespace(command=command, dry_run=dry_run, investor=investor, timeout=timeout, poll_interval=60,
                         from_date=PERIOD["from"], to_date=PERIOD["to"])
        return execute(args, tmp_path / "state.json", state, settings)

    return SimpleNamespace(run=run, form=form, box=box, mailbox=mailbox, read=read, write=database, state=state,
                           clock=clock, data=data, saved=saved)


def test_run_imports_every_investor_and_labels_after_the_writes(world):
    world.read.side_effect = lambda _letter, _path, settings: [with_pans(world.data, settings["CAMS_PAN"])]
    world.box.mark_processed.side_effect = lambda _id: world.write.assert_called()
    assert world.run(entries=(ENTRY, OTHER)) is True
    assert world.form.call_count == world.write.call_count == world.box.mark_processed.call_count == 2
    assert world.state["pending"] == {}


def test_only_the_named_investor_is_used(world):
    assert world.run("request", entries=(ENTRY, OTHER), investor="two") is True
    assert list(world.state["pending"]) == ["two"]
    with pytest.raises(JobError, match="--investor"):
        world.run("request", investor="three")


def test_investors_saved_in_the_app_replace_the_file(world):
    world.saved.return_value = ("owner", load_investors({"CAMS_INVESTORS": json.dumps([{**OTHER, "portfolio": "p1"}])}))
    world.saved.return_value[1]["two"].settings["CAMS_CONFIRMATION_TEXT"] = "Sent"
    assert world.run(dry_run=True) is True
    world.write.assert_not_called()
    world.box.mark_processed.assert_not_called()
    assert world.run("request") is True
    assert list(world.state["pending"]) == ["two"]


def test_a_saved_investor_without_a_portfolio_is_not_imported(world):
    world.saved.return_value = ("owner", load_investors({"CAMS_INVESTORS": json.dumps([{**ENTRY, "portfolio": ""}])}))
    with pytest.raises(JobError, match="Choose the portfolio of investor 1"):
        world.run()
    world.form.assert_not_called()


def test_one_investors_failure_does_not_stop_the_others(world, capsys):
    world.form.side_effect = [ValueError("ABCDE1234F"), None]
    assert world.run("request", entries=(ENTRY, OTHER)) is False
    assert world.form.call_count == 2
    error = capsys.readouterr().err
    assert "investor 1: stopped unexpectedly (ValueError)" in error
    assert "ABCDE1234F" not in error


def test_an_awaited_statement_is_not_requested_again(world):
    world.state["pending"] = {**PERIOD, "sent": int(world.clock.now)}  # As older versions stored it.
    assert world.run() is True
    world.form.assert_not_called()
    world.write.assert_called_once()


def test_unreadable_and_older_emails_do_not_stop_the_wait(world):
    now = int(world.clock.now)
    letters = [mail.Letter("old", now - 5, email()), mail.Letter("broken", now, email())]
    world.box.letters.side_effect = [letters, [*letters, mail.Letter("new", now + 60, email())]]
    world.read.side_effect = [JobError("wrong password"), [world.data]]
    assert world.run() is True
    assert world.read.call_count == 2
    world.box.mark_processed.assert_called_once_with("new")


def with_pans(data, *pans):
    copy = statement(*((f"folio-{index}", [scheme()]) for index, _ in enumerate(pans)))
    copy.statement_period = data.statement_period
    for folio, pan in zip(copy.folios, pans, strict=True):
        folio.PAN = pan
    return copy


@pytest.mark.parametrize("dry_run", [True, False])
@pytest.mark.parametrize("own, printed", [
    ("", ("ABCDE1234F", "FGHIJ5678K")), ("ABCDE1234F", ("ABCDE1234F", "FGHIJ5678K")), ("ABCDE1234F", ("FGHIJ5678K",)),
])
def test_statements_with_other_pans_are_never_imported(world, caplog, own, printed, dry_run):
    world.state["pending"] = {"one": {**PERIOD, "sent": int(world.clock.now)}}
    world.read.return_value = [with_pans(world.data, *printed)]
    assert world.run("fetch", entries=({**ENTRY, "pan": own},), dry_run=dry_run) is True
    world.write.assert_not_called()
    world.box.mark_processed.assert_not_called()
    assert "PAN" in caplog.text
    assert "FGHIJ5678K" not in caplog.text


def test_a_failed_import_is_replayed_and_never_labelled(world):
    world.state["pending"] = {"one": {**PERIOD, "sent": int(world.clock.now)}}
    world.write.side_effect = JobError("database failed")
    assert world.run("fetch") is False
    world.box.mark_processed.assert_not_called()
    world.write.side_effect = None
    assert world.run("fetch") is True
    world.box.mark_processed.assert_called_once_with("new")


@pytest.mark.parametrize("arrives", [True, False])
def test_an_overdue_request_ends_after_one_last_look(world, capsys, arrives):
    world.state["pending"] = {"one": {**PERIOD, "sent": int(world.clock.now) - 3 * 86400}}
    if not arrives:
        world.box.letters.side_effect = lambda *_: []
    assert world.run("fetch") is arrives
    assert world.state["pending"] == {}
    assert ("within two days" in capsys.readouterr().err) is not arrives


def test_a_refused_request_is_not_awaited(world):
    def refuse(*args):
        args[-1]()
        raise cli.browser.Unconfirmed("No folios")

    world.form.side_effect = refuse
    assert world.run() is False
    world.form.assert_called_once()
    assert world.state["pending"] == {}


def test_bad_mail_sign_in_stops_run_before_cams(world):
    world.mailbox.side_effect = JobError("Gmail IMAP sign-in failed.")
    assert world.run() is False
    world.form.assert_not_called()


@pytest.mark.parametrize("dry_run", [True, False])
def test_request_alone_never_opens_gmail(world, dry_run):
    assert world.run("request", dry_run=dry_run) is True
    world.mailbox.assert_not_called()
    world.form.assert_called_once()


def test_dry_runs_change_nothing(world, tmp_path):
    assert world.run(dry_run=True) is True
    assert world.state == {}
    world.state["pending"] = {"one": {**PERIOD, "sent": int(world.clock.now)}}
    assert world.run("fetch", dry_run=True) is True
    assert "one" in world.state["pending"]
    world.write.assert_not_called()
    world.box.mark_processed.assert_not_called()
    assert not (tmp_path / "state.json").exists()


@pytest.mark.parametrize("line", ["", "CAMS_PAN=\n"])
def test_single_investor_settings_work_without_a_pan(tmp_path, line):
    env = tmp_path / ".env"
    env.write_text(f"CAMS_STATE_DIR={tmp_path}\nCAMS_EMAIL=sample@example.com\nCAMS_PDF_PASSWORD=samplePassword\n{line}")
    env.chmod(0o600)
    investor = configured_investors(load_config(env))["default"]
    assert investor.settings["CAMS_PAN"] == ""
    assert investor.settings["GMAIL_EMAIL"] == "sample@example.com"
    with pytest.raises(JobError, match="CAMS_PAN"):
        configured_investors({**investor.settings, "CAMS_PAN": "123"})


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


class FakeForm:
    """The private fields of the CAMS form. Leaving the email requests a session."""

    def __init__(self, status=200, resets=False):
        self.events, self.values = [], {}
        self.status, self.resets = status, resets

    def get_by_role(self, _role, name, exact):
        return self.field(name)

    def get_by_label(self, name, exact):
        return self.field(name)

    def locator(self, _selector):
        return None

    def field(self, name):
        def press_sequentially(value):
            self.events.append(name)
            self.values[name] = value
            if self.resets and name == "Confirm Password":
                self.values = {}

        field = SimpleNamespace(name=name, fill=lambda _value: None, press=lambda _key: None,
                                press_sequentially=press_sequentially)
        field.or_ = lambda _other: field
        return field

    @contextmanager
    def expect_request(self, matches, timeout):
        from tools.cams.browser import URL

        api = "https://www.camsonline.com/api/v1/camsonline"
        assert matches(SimpleNamespace(method="POST", url=api))
        assert not matches(SimpleNamespace(method="POST", url="https://analytics.google.com/g/collect"))
        assert not matches(SimpleNamespace(method="GET", url=URL))
        response = SimpleNamespace(ok=self.status == 200, finished=lambda: self.events.append("session"))
        yield SimpleNamespace(value=SimpleNamespace(response=lambda: response))

    def expect(self, field):
        def to_have_value(wanted, timeout=None):
            # The check right after typing passes: CAMS clears the form a moment later.
            value = self.values.get(field.name, "")
            if timeout and not (wanted.match(value) if hasattr(wanted, "match") else value == wanted):
                raise AssertionError

        return SimpleNamespace(to_have_value=to_have_value)

    def fill(self):
        from tools.cams.browser import _fill_private_fields

        _fill_private_fields(self, lambda primary, _fallback: primary, self.expect, {**SETTINGS, "CAMS_PAN": "ABCDE1234F"})


def test_the_form_waits_for_the_cams_session():
    form = FakeForm()
    form.fill()
    assert form.events == ["Email", "session", "PAN", "Password", "Confirm Password"]


@pytest.mark.parametrize("form", [FakeForm(status=503), FakeForm(resets=True)])
def test_nothing_is_submitted_without_a_cams_session(form):
    with pytest.raises(JobError, match="Nothing was submitted"):
        form.fill()


@pytest.mark.parametrize("selector", ["p1", "Me"])
def test_import_targets_the_selected_portfolio_in_a_multi_owner_database(monkeypatch, tmp_path, selector):
    data = statement(("folio-1", [scheme()]))
    data.statement_period = SimpleNamespace(from_="01-Jan-2025", to="31-Jan-2025")
    other = {"id": "other-id", "owner_id": "another-owner", "name": "Sample", "is_active": True}
    rows = Mock(side_effect=[[other, *PORTFOLIOS], []])
    monkeypatch.setattr(import_cas, "_api_rows", rows)
    check = Mock()
    write = Mock()
    monkeypatch.setattr(import_cas, "check_transaction_portfolios", check)
    monkeypatch.setattr(import_cas, "write_rows", write)
    db = Mock()
    import_statement(data, tmp_path / "state.json", {}, {**SETTINGS, "CAMS_PORTFOLIO": selector}, db)
    assert rows.call_args_list == [
        call(db, "portfolios", is_active="eq.true"),
        call(db, "mf_holdings", owner_id="eq.owner", portfolio_id="eq.p1"),
    ]
    assert check.call_args.args[:2] == (db, "owner")
    assert write.call_args.args[2][0]["portfolio_id"] == "p1"
    assert write.call_args.args[3][0]["portfolio_id"] == "p1"


def test_ambiguous_portfolio_name_stops_before_any_writes(monkeypatch, tmp_path):
    other = {**PORTFOLIOS[0], "id": "other-id", "owner_id": "another-owner"}
    monkeypatch.setattr(import_cas, "_api_rows", Mock(return_value=[other, *PORTFOLIOS]))
    write = Mock()
    monkeypatch.setattr(import_cas, "write_rows", write)
    data = statement(("folio-1", [scheme()]))
    db = Mock()
    with pytest.raises(JobError, match="matches multiple active portfolios"):
        import_statement(data, tmp_path / "state.json", {}, SETTINGS, db)
    write.assert_not_called()


def test_startup_reports_a_missing_env_and_an_unusable_state_directory(tmp_path):
    with pytest.raises(JobError, match="Configuration file not found"):
        load_config(tmp_path / ".env")
    state = tmp_path / "state"
    state.touch()
    lock = locked_state(state)
    with pytest.raises(JobError, match="Cannot open CAMS_STATE_DIR"):
        lock.__enter__()


def test_gmail_sign_in_reports_a_safe_error(monkeypatch):
    connect = Mock(side_effect=imaplib.IMAP4.error("private mailbox response"))
    monkeypatch.setattr(mail, "connect_imap", connect)
    settings = {**SETTINGS, "GMAIL_EMAIL": "sample@example.com", "GMAIL_APP_PASSWORD": "dummy"}
    session = mailbox(settings, dry_run=True)
    with pytest.raises(JobError, match="Gmail IMAP sign-in failed") as error:
        session.__enter__()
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
