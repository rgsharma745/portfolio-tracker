"""Offline tests for the CAMS sync job: one submission, the right email, nothing private in logs."""

from __future__ import annotations

import json
from argparse import Namespace
from contextlib import nullcontext
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any
from unittest.mock import Mock

import pytest
import requests

from lib.jobs import JobError
from tests.test_cams_automation import SENDER, email
from tests.test_import_cas import PORTFOLIOS, scheme, statement
from tools import import_cas
from tools.cams import browser, mail, sync

ENTRY = {
    "id": "one", "email": "sample@example.com", "pan": "ABCDE1234F",
    "pdf_password": "samplePassword", "gmail_app_password": "sampleApp",
}
CONFIG = {
    "CAMS_INVESTORS": json.dumps([ENTRY]), "CAMS_CONFIRMATION_TEXT": "Sent to {email}. Ref {reference}.",
}


class FakeDatabase:
    """Just enough PostgREST: equality filters on in-memory cams_syncs rows."""

    def __init__(self, *rows: dict[str, Any]):
        self.syncs = list(rows)
        self.history: list[str] = []

    def rows(self, _db: Any, table: str, **filters: str) -> list[dict[str, Any]]:
        if table == "portfolios":
            return [PORTFOLIOS[0]]
        if table != "cams_syncs":
            return []
        return [dict(row) for row in self.syncs if self._matches(row, filters)]

    def update(self, _table: str, values: dict[str, Any], **filters: str) -> SimpleNamespace:
        matched = [row for row in self.syncs if self._matches(row, filters)]
        for row in matched:
            row.update(values)
            if "status" in values:
                self.history.append(values["status"])
        return SimpleNamespace(status_code=200, json=lambda: matched)

    @staticmethod
    def _matches(row: dict[str, Any], filters: dict[str, str]) -> bool:
        return all(f"eq.{row[key]}" == value for key, value in filters.items() if key != "select")


def queued(**overrides: Any) -> dict[str, Any]:
    return {
        "id": "s1", "owner_id": "owner", "investor": "one", "portfolio_id": "p1", "request_id": "r1",
        "runner": "github", "method": "automatic",
        "from_date": "2025-01-01", "to_date": "2025-01-31", "status": "queued", "requested_at": None,
        "started_at": "2025-01-31T06:00:00+00:00",
        "message": None, "preview": None, **overrides,
    }


def waiting(**overrides: Any) -> dict[str, Any]:
    return queued(status="waiting", requested_at=datetime.now(UTC).isoformat(), **overrides)


def parsed(start: str = "01-Jan-2025", end: str = "31-Jan-2025", pan: str | None = "ABCDE1234F") -> Any:
    data = statement(("folio-1", [scheme()]))
    data.statement_period = SimpleNamespace(from_=start, to=end)
    for folio in data.folios:
        folio.PAN = pan
    return data


def letter(id_: str = "m1", minutes: int = 1) -> mail.Letter:
    return mail.Letter(id_, (datetime.now(UTC) + timedelta(minutes=minutes)).timestamp(), email())


@pytest.fixture
def world(monkeypatch: pytest.MonkeyPatch, tmp_path: Any) -> Any:
    clock = [0.0]
    started = datetime.now(UTC).timestamp()
    monkeypatch.setattr(sync, "time", SimpleNamespace(
        monotonic=lambda: clock[0], time=lambda: started + clock[0],
        sleep=lambda seconds: clock.__setitem__(0, clock[0] + seconds)))
    box = Mock()
    box.letters.return_value = [letter()]
    monkeypatch.setattr(sync, "mailbox", lambda *_a, **_k: nullcontext(box))
    read = Mock(return_value=[parsed()])
    monkeypatch.setattr(sync, "read_statements", read)
    monkeypatch.setattr(import_cas, "check_transaction_portfolios", Mock())

    def submit(_state: Any, _settings: Any, _start: Any, _end: Any, _dry: bool, before: Any) -> None:
        before()

    form = Mock(side_effect=submit)
    monkeypatch.setattr(browser, "request_statement", form)

    def run(db: FakeDatabase, timeout: int = 120, runner: str = "github") -> bool:
        monkeypatch.setattr(import_cas, "_api_rows", db.rows)
        return sync.run(sync.Queue(db, "owner", runner), sync.load_investors(CONFIG), tmp_path, timeout, 60)  # type: ignore[arg-type]

    return SimpleNamespace(box=box, read=read, form=form, run=run, clock=clock)


def test_requests_once_then_saves_a_preview_before_labeling(world: Any) -> None:
    db = FakeDatabase(queued())
    world.box.letters.side_effect = [[], [letter()]]
    world.box.mark_processed.side_effect = lambda _id: db.history.append("label")
    assert world.run(db) is True
    world.form.assert_called_once()
    assert db.history == ["requesting", "waiting", "ready", "label"]
    preview = db.syncs[0]["preview"]
    assert preview["holdings"][0]["units"] == "12"
    assert preview["holdings"][0]["current_units"] is None
    assert len(preview["transactions"]) == 1
    json.dumps(preview)


@pytest.mark.parametrize(("runner", "other"), [("github", "server"), ("server", "github")])
def test_each_runner_works_only_on_its_own_syncs(world: Any, runner: str, other: str) -> None:
    db = FakeDatabase(
        queued(runner=other), waiting(id="s2", runner=other), queued(id="s3", request_id="r3", runner=runner),
    )
    assert world.run(db, runner=runner) is True
    world.form.assert_called_once()
    assert [row["status"] for row in db.syncs] == ["queued", "waiting", "ready"]


@pytest.mark.parametrize(("extra", "runner"), [({"GITHUB_ACTIONS": "true"}, "github"), ({}, "server")])
def test_the_job_knows_where_it_runs(monkeypatch: pytest.MonkeyPatch, extra: dict[str, str], runner: str) -> None:
    run = Mock(return_value=True)
    monkeypatch.setattr(sync, "run", run)
    monkeypatch.setattr(sync, "service_client", Mock())
    monkeypatch.setattr(sync, "check_service_key", Mock())
    owner = "00000000-0000-4000-8000-000000000001"
    args = Namespace(dry_run=False, timeout=0, poll_interval=1)
    assert sync.execute(args, {**CONFIG, "CAMS_OWNER_ID": owner, **extra}) is True
    assert run.call_args.args[0].runner == runner


@pytest.mark.parametrize("runner", ["github", "server"])
def test_an_unconfirmed_request_ends_with_what_cams_said(
    world: Any, caplog: pytest.LogCaptureFixture, runner: str
) -> None:
    def submit(*args: Any) -> None:
        args[-1]()
        raise browser.Unconfirmed("Invalid request for Sample Person")

    world.form.side_effect = submit
    db = FakeDatabase(queued(runner=runner))
    with caplog.at_level("INFO", logger="tools.cams"):
        assert world.run(db, runner=runner) is False
    world.form.assert_called_once()
    world.box.letters.assert_not_called()  # No look for an email, and no waiting.
    assert db.syncs[0]["status"] == "failed"
    assert "Invalid request for Sample Person" in db.syncs[0]["message"]
    # Only GitHub's log is public.
    assert ("Sample Person" in caplog.text) is (runner == "server")


def test_a_browser_failure_after_submitting_ends_the_sync(world: Any) -> None:
    def submit(*args: Any) -> None:
        args[-1]()
        raise JobError("CAMS browser failed at step 'submit once and wait for confirmation'.")

    world.form.side_effect = submit
    db = FakeDatabase(queued())
    assert world.run(db) is False
    world.form.assert_called_once()
    assert db.syncs[0]["status"] == "failed"
    assert "submit once" in db.syncs[0]["message"]


def test_what_cams_said_is_short_and_without_the_typed_values() -> None:
    settings = {"CAMS_EMAIL": ENTRY["email"], "CAMS_PAN": ENTRY["pan"], "CAMS_PDF_PASSWORD": ENTRY["pdf_password"]}
    lines = ["Error", "No folios  for SAMPLE@example.com, abcde1234f, samplePassword"]
    assert browser.readable(lines, settings) == "Error No folios for {email}, {pan}, {password}"
    assert len(browser.readable(["x" * 1000], settings)) == browser.SHOWN_LIMIT + 1
    assert "showed no message" in str(browser.Unconfirmed(browser.readable([], settings)))


@pytest.mark.parametrize("after_submit", [False, True])
def test_a_challenge_fails_the_sync(world: Any, after_submit: bool) -> None:
    def submit(*args: Any) -> None:
        if after_submit:
            args[-1]()
        raise browser.Blocked("CAMS presented CAPTCHA or blocked access.")

    world.form.side_effect = submit
    db = FakeDatabase(queued())
    assert world.run(db) is False
    world.form.assert_called_once()
    assert db.syncs[0]["status"] == "failed"
    assert "CAPTCHA" in db.syncs[0]["message"]


def test_bad_mail_sign_in_stops_before_cams(world: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sync, "mailbox", Mock(side_effect=JobError("Gmail IMAP sign-in failed.")))
    db = FakeDatabase(queued())
    assert world.run(db) is False
    world.form.assert_not_called()
    assert db.syncs[0]["status"] == "failed"


def test_other_statements_are_left_alone(world: Any) -> None:
    world.box.letters.return_value = [letter("early", -5), letter("period"), letter("pan"), letter("broken")]
    world.read.side_effect = [[parsed(end="30-Jan-2025")], [parsed(pan="ZZZZZ9999Z")], JobError("wrong password")]
    db = FakeDatabase(waiting())
    assert world.run(db) is True
    assert world.read.call_count == 3
    world.box.mark_processed.assert_not_called()
    assert (db.syncs[0]["status"], db.syncs[0]["message"]) == (
        "waiting", "A CAMS email was skipped: wrong password. Still waiting.")


def ist(text: str) -> float:
    return datetime.fromisoformat(f"{text}+05:30").timestamp()


def test_a_statement_requested_by_hand_is_found_without_opening_cams(world: Any) -> None:
    # The owner filled in the CAMS form hours before starting the sync in the app.
    early = mail.Letter("early", ist("2025-01-30T23:59:59"), email())
    by_hand = mail.Letter("by-hand", ist("2025-01-31T00:00:01"), email())
    world.box.letters.return_value = [early, by_hand]
    db = FakeDatabase(waiting(method="manual"))
    assert world.run(db) is True
    world.form.assert_not_called()
    world.read.assert_called_once()
    world.box.mark_processed.assert_called_once_with("by-hand")
    assert world.box.letters.call_args.args[1] == ist("2025-01-31T00:00:00")
    assert db.syncs[0]["status"] == "ready"


def test_a_statement_requested_by_hand_must_cover_the_chosen_dates(world: Any) -> None:
    world.read.return_value = [parsed(end="30-Jan-2025")]
    db = FakeDatabase(waiting(method="manual"))
    assert world.run(db) is True
    assert (db.syncs[0]["status"], db.syncs[0]["message"]) == (
        "waiting", "A CAMS email was skipped: it covers another period. Still waiting.")
    world.box.mark_processed.assert_not_called()


def test_a_manual_request_is_overdue_two_days_after_it_was_started(world: Any) -> None:
    world.box.letters.return_value = []
    started = (datetime.now(UTC) - timedelta(days=1)).isoformat()
    db = FakeDatabase({**waiting(method="manual"), "requested_at": started})  # Its last day is long past.
    assert world.run(db) is True
    db.syncs[0]["requested_at"] = (datetime.now(UTC) - timedelta(days=3)).isoformat()
    assert world.run(db) is False
    assert db.syncs[0]["status"] == "failed"


def test_network_trouble_while_saving_is_retried(world: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(import_cas, "check_transaction_portfolios",
                        Mock(side_effect=[requests.ConnectionError("private"), None]))
    db = FakeDatabase(waiting())
    assert world.run(db) is True
    assert db.syncs[0]["status"] == "ready"


def test_import_conflicts_reach_the_owner(world: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(import_cas, "check_transaction_portfolios",
                        Mock(side_effect=JobError(import_cas.PORTFOLIO_CONFLICT)))
    db = FakeDatabase(waiting())
    assert world.run(db) is False
    assert (db.syncs[0]["status"], db.syncs[0]["message"]) == ("failed", import_cas.PORTFOLIO_CONFLICT)
    world.box.mark_processed.assert_not_called()


def test_overdue_unknown_and_foreign_syncs(world: Any) -> None:
    old = (datetime.now(UTC) - timedelta(days=3)).isoformat()
    db = FakeDatabase(
        {**waiting(), "requested_at": old},
        queued(id="s2", investor="stranger"),
        queued(id="s3", owner_id="someone-else"),
    )
    world.box.letters.return_value = []
    assert world.run(db) is False
    assert [row["status"] for row in db.syncs] == ["failed", "failed", "queued"]
    world.form.assert_not_called()


def test_a_rerun_uses_a_late_email_without_asking_cams_again(world: Any) -> None:
    old = (datetime.now(UTC) - timedelta(days=3)).isoformat()
    db = FakeDatabase({**waiting(), "requested_at": old})
    assert world.run(db) is True
    assert db.syncs[0]["status"] == "ready"
    world.form.assert_not_called()


def test_waiting_for_an_email_is_logged_at_every_check(world: Any, caplog: pytest.LogCaptureFixture) -> None:
    world.box.letters.return_value = []
    with caplog.at_level("INFO", logger="tools.cams"):
        assert world.run(FakeDatabase(waiting())) is True
    assert caplog.messages == [
        "Checking Gmail for 1 awaited statement(s).",
        "1 statement(s) not here yet. Next check in 60 seconds; this run stops waiting in 2 minute(s).",
        "Checking Gmail for 1 awaited statement(s).",
        "1 statement(s) not here yet. Next check in 60 seconds; this run stops waiting in 1 minute(s).",
        "Checking Gmail for 1 awaited statement(s).",
        "1 statement(s) still awaited. Check again later from the app.",
    ]


def checks_at(world: Any) -> list[float]:
    """Records the time of every Gmail check, none of which finds an email."""
    times: list[float] = []

    def look(*_: Any) -> list[Any]:
        times.append(world.clock[0])
        return []

    world.box.letters.side_effect = look
    return times


def test_the_wait_between_gmail_checks_doubles(world: Any) -> None:
    times = checks_at(world)
    assert world.run(FakeDatabase(queued()), timeout=600) is True
    # The last look, when a GitHub run ends, is never skipped.
    assert times == [60, 120, 240, 480, 600]


def test_the_wait_goes_on_when_cron_starts_the_server_job_again(world: Any) -> None:
    times = checks_at(world)
    db = FakeDatabase(waiting(runner="server"))
    while world.clock[0] < 3 * 3600:
        assert world.run(db, timeout=600, runner="server") is True
        world.clock[0] += 60 - world.clock[0] % 60
    gaps = [round((after - before) / 60) for before, after in zip(times, times[1:], strict=False)]
    assert gaps[:5] == [1, 2, 4, 8, 16]
    # Up to a minute late, when a check falls due between two runs.
    assert set(gaps[5:]) <= {30, 31}
    assert len(gaps) > 6


def test_check_again_in_the_app_looks_at_once(world: Any) -> None:
    times = checks_at(world)
    db = FakeDatabase(waiting(runner="server"))
    world.run(db, timeout=600, runner="server")
    world.run(db, timeout=0, runner="server")
    assert times == [0, 60, 180, 420]
    db.syncs[0]["started_at"] = "2025-01-31T06:15:00+00:00"
    world.run(db, timeout=0, runner="server")
    assert times == [0, 60, 180, 420, 600]


def test_a_new_request_does_not_wait_for_the_next_gmail_check(world: Any) -> None:
    db = FakeDatabase(waiting(runner="server"))
    asked: list[float] = []

    def look(*_: Any) -> list[Any]:
        if world.clock[0] == 420:  # The next check is eight minutes away.
            db.syncs.append(queued(id="s2", request_id="r2", runner="server"))
        return []

    def submit(*args: Any) -> None:
        asked.append(world.clock[0])
        args[-1]()

    world.box.letters.side_effect = look
    world.form.side_effect = submit
    # Queued just after the pass that looked at 420 seconds read the queue.
    rows = db.rows
    db.rows = lambda *a, **k: [  # type: ignore[method-assign]
        row for row in rows(*a, **k) if not (row.get("status") == "queued" and world.clock[0] == 420)]
    assert world.run(db, timeout=600, runner="server") is True
    assert asked == [480]


@pytest.mark.parametrize("content", ["", "[]", "not json"])
def test_an_unreadable_check_file_starts_over(tmp_path: Any, content: str) -> None:
    (tmp_path / "gmail-checks.json").write_text(content)
    assert sync.Backoff(tmp_path, 60).wait(waiting()) == 0


def test_a_newer_request_wins_over_a_running_job(world: Any) -> None:
    db = FakeDatabase(waiting())

    def replaced(*_: Any) -> list[Any]:
        db.syncs[0].update(request_id="r2", status="imported")
        return [parsed()]

    world.read.side_effect = replaced
    assert world.run(db) is True
    assert db.syncs[0]["preview"] is None
    world.box.mark_processed.assert_not_called()


def test_logs_hold_nothing_private(world: Any, caplog: pytest.LogCaptureFixture) -> None:
    world.box.letters.return_value = [letter("broken"), letter("good")]
    world.read.side_effect = [ValueError("Index Fund folio-1 ABCDE1234F"), [parsed()]]
    with caplog.at_level("INFO", logger="tools.cams"):
        assert world.run(FakeDatabase(queued(), queued(id="s2", investor="stranger"))) is False
    assert "Requesting a statement for investor 1." in caplog.messages
    names = (f" {ENTRY['id']}", "stranger")
    for private in (*(v for k, v in ENTRY.items() if k != "id"), *names, SENDER, "folio-1", "Index Fund"):
        assert private not in caplog.text


@pytest.mark.parametrize("value", [
    "", "{}", "[]", "[1]", json.dumps([ENTRY, ENTRY]), json.dumps([{**ENTRY, "pan": "123"}]),
    json.dumps([{**ENTRY, "pdf_password": "two\nlines"}]), json.dumps([{**ENTRY, "gmail_app_password": ""}]),
])
def test_bad_investor_settings_are_refused_without_echoing_them(value: str) -> None:
    with pytest.raises(JobError) as error:
        sync.load_investors({"CAMS_INVESTORS": value})
    assert ENTRY["pdf_password"] not in str(error.value)
    assert ENTRY["email"] not in str(error.value)


def test_the_sender_must_be_an_email_address() -> None:
    assert sync.load_investors(CONFIG)["one"].settings["CAMS_SENDER"] == "donotreply@camsonline.com"
    with pytest.raises(JobError, match="CAMS_SENDER must be an email address"):
        sync.load_investors({**CONFIG, "CAMS_SENDER": 'x" OR ALL'})


def without_pan(**overrides: Any) -> dict[str, Any]:
    return {**{key: value for key, value in ENTRY.items() if key != "pan"}, **overrides}


@pytest.mark.parametrize("entry", [without_pan(), without_pan(pan="")])
def test_pan_is_optional(entry: dict[str, Any], capsys: pytest.CaptureFixture[str]) -> None:
    investors = sync.load_investors({"CAMS_INVESTORS": json.dumps([entry])})
    assert investors["one"].settings["CAMS_PAN"] == ""
    sync.mask_secrets(investors)
    assert "::add-mask::" not in capsys.readouterr().out.splitlines()
    assert sync.mismatch(parsed(), queued(), investors["one"]) is None
    assert sync.mismatch(parsed(start="02-Jan-2025"), queued(), investors["one"]) == "it covers another period"


def test_a_statement_with_several_pans_is_refused() -> None:
    data = statement(("folio-1", [scheme()]), ("folio-2", [scheme()]))
    data.statement_period = SimpleNamespace(from_="01-Jan-2025", to="31-Jan-2025")
    data.folios[0].PAN, data.folios[1].PAN = "ABCDE1234F", "FGHIJ5678K"
    unnamed = sync.load_investors({"CAMS_INVESTORS": json.dumps([without_pan()])})["one"]
    assert "more than one PAN" in (sync.mismatch(data, queued(), unnamed) or "")
    named = sync.load_investors(CONFIG)["one"]
    assert "more than one PAN" in (sync.mismatch(data, queued(), named) or "")


def test_investors_who_share_an_email_each_need_a_pan() -> None:
    other = without_pan(id="two", email="SAMPLE@example.com")
    ambiguous = {"CAMS_INVESTORS": json.dumps([ENTRY, other])}
    with pytest.raises(JobError, match="investor 2 needs a pan"):
        sync.load_investors(ambiguous)
    sync.load_investors({"CAMS_INVESTORS": json.dumps([ENTRY, {**other, "pan": "FGHIJ5678K"}])})
    sync.load_investors({"CAMS_INVESTORS": json.dumps([ENTRY, {**other, "email": "other@example.com"}])})


SAVED = {
    "owner_id": "00000000-0000-4000-8000-000000000001", "investor": "saved", "email": "saved@example.com",
    "gmail_email": None, "portfolio_id": None, "confirmation_text": "Saved text {email} {reference}",
    "pan": None, "pdf_password": "savedPdf", "gmail_app_password": "savedApp",
}
DATABASE = {"SUPABASE_URL": "http://127.0.0.1:54321", "SUPABASE_SERVICE_ROLE_KEY": "sb_secret_dummy"}


def saved_in_app(monkeypatch: pytest.MonkeyPatch, status: int, *rows: dict[str, Any]) -> None:
    client = Mock()
    client.rpc.return_value = SimpleNamespace(status_code=status, json=lambda: list(rows))
    monkeypatch.setattr(sync, "service_client", Mock(return_value=client))


def test_investors_saved_in_the_app_come_first(monkeypatch: pytest.MonkeyPatch) -> None:
    saved_in_app(monkeypatch, 200, SAVED)
    for environ in (DATABASE, {**CONFIG, **DATABASE, "CAMS_OWNER_ID": "other"}):
        owner, investors = sync.configured(environ)
        assert owner == SAVED["owner_id"]
        settings = investors["saved"].settings
        assert (settings["CAMS_CONFIRMATION_TEXT"], settings["CAMS_PAN"]) == (SAVED["confirmation_text"], "")
        assert settings["GMAIL_EMAIL"] == SAVED["email"]


@pytest.mark.parametrize("status", [200, 404])
def test_older_settings_apply_only_while_nothing_is_saved(monkeypatch: pytest.MonkeyPatch, status: int) -> None:
    saved_in_app(monkeypatch, status)
    owner, investors = sync.configured({**CONFIG, **DATABASE, "CAMS_OWNER_ID": "owner"})
    assert (owner, list(investors)) == ("owner", ["one"])
    with pytest.raises(JobError, match="Add a CAMS investor"):
        sync.configured(DATABASE)


def test_a_failed_read_never_falls_back(monkeypatch: pytest.MonkeyPatch) -> None:
    saved_in_app(monkeypatch, 500)
    with pytest.raises(JobError, match="HTTP 500"):
        sync.configured({**CONFIG, **DATABASE})
    saved_in_app(monkeypatch, 200, SAVED, {**SAVED, "owner_id": "other", "investor": "b"})
    with pytest.raises(JobError, match="More than one login"):
        sync.configured({**CONFIG, **DATABASE})


def test_saved_values_are_masked_on_github(
    world: Any, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str],
) -> None:
    saved_in_app(monkeypatch, 200, SAVED)
    assert sync.execute(Namespace(dry_run=True), {**DATABASE, "GITHUB_ACTIONS": "true"}) is True
    output = capsys.readouterr().out.splitlines()
    for key in ("email", "pdf_password", "gmail_app_password"):
        assert f"::add-mask::{SAVED[key]}" in output


def test_dry_run_with_older_settings_needs_no_database(world: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    client = Mock()
    monkeypatch.setattr(sync, "service_client", client)
    assert sync.execute(Namespace(dry_run=True), CONFIG) is True
    assert world.form.call_args.args[4] is True
    client.assert_not_called()


def test_masking_registers_each_value_on_github(world: Any, capsys: pytest.CaptureFixture[str]) -> None:
    sync.execute(Namespace(dry_run=True), {**CONFIG, "GITHUB_ACTIONS": "true"})
    output = capsys.readouterr().out.splitlines()
    assert "::add-mask::ABCDE1234F" in output
    sync.execute(Namespace(dry_run=True), CONFIG)
    assert "add-mask" not in capsys.readouterr().out


def test_unexpected_errors_print_no_details(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(sync, "execute", Mock(side_effect=ValueError("private")))
    assert sync.main([]) == 1
    assert "private" not in capsys.readouterr().err
