"""The jobs end to end against the database, with the network replaced by fixed data.

Each test creates its own holdings under a throwaway user (removed with the user) and uses
unique scheme codes and symbols, cleaning up the shared market rows it wrote.
"""

from __future__ import annotations

import json
import os
import random
import shutil
import subprocess
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from unittest.mock import Mock

import pytest
from requests import RequestException, Response

from jobs import backup, fetch_nav, fetch_nps_nav, fetch_prices, keepalive, snapshot
from jobs.providers import Quote
from lib import jobs as joblib
from lib.jobs import JobError
from lib.supabase_rest import SupabaseRest

from .conftest import AuthUser

TODAY = date(2026, 11, 4)


def rows(db: SupabaseRest, table: str, **filters: str) -> list[dict[str, Any]]:
    resp = db.select(table, **filters)
    assert resp.status_code == 200, resp.text
    return resp.json()


def insert(db: SupabaseRest, table: str, row: dict[str, Any]) -> dict[str, Any]:
    resp = db.insert(table, row)
    assert resp.status_code == 201, resp.text
    return resp.json()[0]


@pytest.fixture
def portfolio(service: SupabaseRest, user_a: AuthUser) -> Iterator[dict[str, Any]]:
    p = insert(
        service,
        "portfolios",
        {"owner_id": user_a.id, "name": f"pytest-{random.randrange(10**9)}"},
    )
    yield p
    service.delete("portfolios", id=f"eq.{p['id']}")


@pytest.fixture
def codes(service: SupabaseRest) -> Iterator[list[str]]:
    """Two numeric scheme codes (AMFI codes are numbers) that no real fund uses here."""
    picked = [str(90_000_000 + random.randrange(9_000_000)) for _ in range(2)]
    yield picked
    for code in picked:
        service.delete("mf_nav_latest", scheme_code=f"eq.{code}")


@pytest.fixture
def symbols(service: SupabaseRest) -> Iterator[dict[str, str]]:
    tag = f"{random.randrange(10**6):06d}"
    picked = {"india": f"PYIN{tag}", "us": f"PYUS{tag}", "equity": f"PYRS{tag}"}
    yield picked
    for s in picked.values():
        service.delete("stock_price_latest", symbol=f"eq.{s}")


HEADING = "Open Ended Schemes(Equity Scheme - Flexi Cap Fund)"


def amfi_file(navs: dict[str, str], nav_date: str = "03-Nov-2026") -> str:
    filler = "\n".join(f"{100000 + i};-;-;Filler Fund {i};Direct;Growth;10.0;{nav_date}" for i in range(150))
    held = "\n".join(f"{code};-;-;Pytest Fund;Direct;Growth;{nav};{nav_date}" for code, nav in navs.items())
    return f"Scheme Code;x;x;Scheme Name;Plan;Option;Net Asset Value;Date\n{filler}\n{HEADING}\n{held}\n"


# ---- fetch_nav ----


def test_fetch_nav_stores_held_codes_only_and_reports_unmatched(
    service: SupabaseRest, user_a: AuthUser, portfolio: dict[str, Any], codes: list[str]
) -> None:
    held, missing = codes
    for code, units in ((held, 1), (missing, 1), ("100000", 0)):
        insert(
            service,
            "mf_holdings",
            {"owner_id": user_a.id, "portfolio_id": portfolio["id"], "scheme_name": f"Pytest {code}", "scheme_code": code, "units": units},
        )
    file = amfi_file({held: "12.3456"})

    summary = fetch_nav.work(service, download=lambda: file)
    assert missing in summary["unmatched"]
    assert held not in summary["unmatched"]
    stored = rows(service, "mf_nav_latest", scheme_code=f"eq.{held}")
    assert Decimal(str(stored[0]["nav"])) == Decimal("12.3456")
    assert stored[0]["nav_date"] == "2026-11-03"
    assert stored[0]["category"] == "Equity Scheme - Flexi Cap Fund"
    # The AMFI file contains this closed fund, which needs no NAV refresh.
    assert rows(service, "mf_nav_latest", scheme_code="eq.100000") == []

    # Re-running (or a holiday with no new date) changes nothing and adds no rows.
    fetch_nav.work(service, download=lambda: file)
    assert len(rows(service, "mf_nav_latest", scheme_code=f"eq.{held}")) == 1
    # The next day moves the NAV into prev_nav, which is how "today" works.
    fetch_nav.work(service, download=lambda: amfi_file({held: "12.5"}, "04-Nov-2026"))
    after = rows(service, "mf_nav_latest", scheme_code=f"eq.{held}")[0]
    assert Decimal(str(after["prev_nav"])) == Decimal("12.3456")
    assert after["nav_date"] == "2026-11-04"


def test_fetch_nav_fails_on_a_broken_file(service: SupabaseRest, user_a: AuthUser, portfolio: dict[str, Any], codes: list[str]) -> None:
    insert(
        service,
        "mf_holdings",
        {"owner_id": user_a.id, "portfolio_id": portfolio["id"], "scheme_name": "Pytest", "scheme_code": codes[0], "units": 1},
    )
    with pytest.raises(joblib.JobError, match="empty or broken"):
        fetch_nav.work(service, download=lambda: "<html>maintenance</html>")


# ---- fetch_nps_nav ----


@pytest.fixture
def nps_codes(service: SupabaseRest) -> Iterator[list[str]]:
    """Three NPS-style scheme codes that no real scheme uses."""
    picked = [f"SMPY{random.randrange(10**6):06d}" for _ in range(3)]
    yield picked
    for code in picked:
        service.delete("nps_nav_latest", scheme_code=f"eq.{code}")


def trust_file(navs: dict[str, str], nav_date: str = "2026-11-06") -> str:
    head = "ID\tDATE OF NAV\tPFM NAME\tSCHEME ID\tSCHEME NAME\tNAV VALUE\n"
    filler = "".join(f"{i}\t{nav_date}\tPFM\tSMFILL{i:04d}\tFiller\t10\n" for i in range(150))
    held = "".join(f"9\t{nav_date}\tPFM\t{code}\tPytest\t{nav}\n" for code, nav in navs.items())
    return head + filler + held


def test_fetch_nps_nav_stores_held_codes_skips_manual_and_reports_unmatched(
    service: SupabaseRest, user_a: AuthUser, portfolio: dict[str, Any], nps_codes: list[str]
) -> None:
    held, manual, missing = nps_codes
    for cls, code in zip("ECG", nps_codes, strict=True):
        insert(service, "nps_holdings", {
            "owner_id": user_a.id, "portfolio_id": portfolio["id"], "account": "Pytest PRAN",
            "scheme_class": cls, "scheme_code": code, "scheme_name": f"Pytest {cls}", "units": 10,
        })
    insert(service, "nps_nav_latest", {"scheme_code": manual, "nav": 99, "nav_date": "2026-11-01",
                                       "is_manual": True})
    file = trust_file({held: "55.1949", manual: "12"})
    source = fetch_nps_nav.Source("test", lambda: file, fetch_nps_nav.parse_trust_file)

    summary = fetch_nps_nav.work(service, sources=[source])
    # Other users' codes (e.g. the local seed) may be unmatched too: check membership.
    assert missing in summary["unmatched"]
    assert held not in summary["unmatched"]
    assert manual not in summary["unmatched"]
    assert summary["source"] == "test"
    stored = rows(service, "nps_nav_latest", scheme_code=f"eq.{held}")[0]
    assert Decimal(str(stored["nav"])) == Decimal("55.1949")
    assert stored["nav_date"] == "2026-11-06"
    assert Decimal(str(rows(service, "nps_nav_latest", scheme_code=f"eq.{manual}")[0]["nav"])) == 99
    assert rows(service, "nps_nav_latest", scheme_code="eq.SMFILL0000") == []

    nxt = fetch_nps_nav.Source("test", lambda: trust_file({held: "56"}, "2026-11-07"),
                               fetch_nps_nav.parse_trust_file)
    fetch_nps_nav.work(service, sources=[nxt])
    after = rows(service, "nps_nav_latest", scheme_code=f"eq.{held}")[0]
    assert Decimal(str(after["prev_nav"])) == Decimal("55.1949")
    assert after["nav_date"] == "2026-11-07"


def test_fetch_nps_nav_fails_when_no_source_works(
    service: SupabaseRest, user_a: AuthUser, portfolio: dict[str, Any], nps_codes: list[str]
) -> None:
    insert(service, "nps_holdings", {
        "owner_id": user_a.id, "portfolio_id": portfolio["id"], "account": "Pytest PRAN",
        "scheme_class": "E", "scheme_code": nps_codes[0], "scheme_name": "Pytest E",
    })
    broken = fetch_nps_nav.Source("x", lambda: "<html>maintenance</html>", fetch_nps_nav.parse_trust_file)
    with pytest.raises(joblib.JobError, match="No NPS NAV source worked"):
        fetch_nps_nav.work(service, sources=[broken])


# ---- fetch_prices ----


class FakeProvider:
    def __init__(self, name: str, prices: dict[str, str]) -> None:
        self.name = name
        self.prices = prices
        self.asked: set[str] = set()

    def fetch(self, wanted: set[str], today: date) -> dict[str, Quote]:
        self.asked |= wanted
        return {s: Quote(Decimal(p), date(2026, 11, 3), self.name) for s, p in self.prices.items() if s in wanted}


def test_fetch_prices_uses_fallbacks_skips_manual_and_stores_fx(
    service: SupabaseRest, user_a: AuthUser, portfolio: dict[str, Any], symbols: dict[str, str]
) -> None:
    pid = portfolio["id"]
    base = {"owner_id": user_a.id, "portfolio_id": pid, "quantity": 1, "invested": 1}
    insert(service, "stock_holdings", {**base, "market": "IN", "symbol": symbols["india"], "currency": "INR"})
    insert(service, "stock_holdings", {**base, "market": "US", "symbol": symbols["us"], "currency": "USD"})
    security = insert(service, "equity_securities", {
        "owner_id": user_a.id, "name": "Payroll shares", "market": "US", "symbol": symbols["equity"],
    })
    equity_grant = insert(service, "equity_grants", {
        "owner_id": user_a.id, "portfolio_id": pid, "security_id": security["id"],
        "kind": "RSU", "label": "pytest", "granted_on": "2025-01-01", "quantity": 10,
    })
    insert(service, "stock_price_latest", {
        "market": "US", "symbol": symbols["equity"], "close": 99,
        "price_date": "2026-11-01", "is_manual": True,
    })
    # The same ticker in India remains eligible for automatic pricing.
    insert(service, "stock_holdings", {
        **base, "market": "IN", "symbol": symbols["equity"], "currency": "INR",
    })
    fx_before = rows(service, "fx_latest", pair="eq.USDINR")

    nse = FakeProvider("nse", {})  # bhavcopy lacks the symbol: the Yahoo fallback is used
    yahoo_in = FakeProvider("yahoo", {symbols["india"]: "1500.5", symbols["equity"]: "256"})
    yahoo_us = FakeProvider("yahoo", {symbols["us"]: "60.25"})
    try:
        summary = fetch_prices.work(
            service,
            today=TODAY,
            nse=nse,
            yahoo_india=yahoo_in,
            yahoo_us=yahoo_us,
            usd_inr=lambda d: Quote(Decimal("85.5"), date(2026, 11, 3), "frankfurter"),
        )
        assert symbols["equity"] not in yahoo_us.asked
        india = rows(service, "stock_price_latest", symbol=f"eq.{symbols['india']}")[0]
        assert Decimal(str(india["close"])) == Decimal("1500.5")
        assert india["source"] == "yahoo"
        manual = rows(service, "stock_price_latest", market="eq.US", symbol=f"eq.{symbols['equity']}")[0]
        india_shared = rows(service, "stock_price_latest", market="eq.IN", symbol=f"eq.{symbols['equity']}")[0]
        assert india_shared["close"] == 256
        assert Decimal(str(manual["close"])) == 99
        assert f"IN:{symbols['india']}" not in summary["missing"]
        assert f"US:{symbols['us']}" not in summary["missing"]
        fx = rows(service, "fx_latest", pair="eq.USDINR")
        assert fx
        assert fx[0]["is_manual"] or summary["fx"] == "frankfurter"
    finally:
        service.delete("equity_grants", id=f"eq.{equity_grant['id']}").raise_for_status()
        service.delete("equity_securities", id=f"eq.{security['id']}").raise_for_status()
        # Put the shared USDINR row back as it was, so local data is not disturbed.
        service.delete("fx_latest", pair="eq.USDINR")
        if fx_before:
            service.request("POST", "/rest/v1/fx_latest", json=fx_before[0], prefer="resolution=merge-duplicates")


def test_fetch_prices_fails_when_nothing_can_be_priced(
    service: SupabaseRest, user_a: AuthUser, portfolio: dict[str, Any], symbols: dict[str, str]
) -> None:
    insert(
        service,
        "stock_holdings",
        {"owner_id": user_a.id, "portfolio_id": portfolio["id"], "market": "IN", "symbol": symbols["india"], "currency": "INR"},
    )
    empty = FakeProvider("x", {})
    # Other local users' symbols are also asked for; none of them are priced either.
    with pytest.raises(joblib.JobError, match="No prices"):
        fetch_prices.work(service, today=TODAY, nse=empty, yahoo_india=empty, yahoo_us=empty, usd_inr=lambda d: None)


def test_prices_cover_both_views_of_us_holdings(monkeypatch: pytest.MonkeyPatch) -> None:
    usd = {"market": "US", "currency": "USD"}
    views = {
        "v_net_worth_positions": [{**usd, "symbol": "SMPL"}],
        "v_stock_positions": [{**usd, "symbol": "SMPLOLD"}],
    }
    monkeypatch.setattr(fetch_prices, "fetch_all", lambda _db, table, *_a, **_k: views.get(table, []))
    assert fetch_prices.held_symbols(SupabaseRest("http://127.0.0.1:1", "test")) == (
        set(), {"SMPL", "SMPLOLD"}, True,
    )


# ---- snapshot ----


def test_snapshot_writes_one_row_per_portfolio_per_day(
    service: SupabaseRest, user_a: AuthUser, portfolio: dict[str, Any], nps_codes: list[str]
) -> None:
    insert(service, "savings_accounts", {"owner_id": user_a.id, "portfolio_id": portfolio["id"], "bank": "Pytest", "balance": 1234.5})
    card = insert(service, "credit_cards", {"owner_id": user_a.id, "portfolio_id": portfolio["id"], "name": f"pytest-{portfolio['id'][:8]}"})
    insert(service, "card_bills", {"owner_id": user_a.id, "card_id": card["id"], "statement_month": "2026-10-01", "due_date": "2026-11-03", "amount": 500, "paid_amount": 100})
    pf = {"owner_id": user_a.id, "portfolio_id": portfolio["id"], "company": "Pytest Co"}
    insert(service, "pf_entries", {**pf, "contribution_type": "monthly", "wage_month": "Oct", "wage_year": 2026, "transaction_date": "2026-11-05", "employee_amount": 1800, "employer_amount": 550.25, "pension_amount": 1250})
    insert(service, "pf_entries", {**pf, "contribution_type": "interest", "transaction_date": "2026-08-20", "employee_amount": 100, "employer_amount": 50, "pension_amount": 0})
    ppf = {"owner_id": user_a.id, "portfolio_id": portfolio["id"], "account": "Pytest PPF"}
    insert(service, "ppf_entries", {**ppf, "entry_type": "investment", "entry_date": "2026-04-05", "amount": 150000})
    insert(service, "ppf_entries", {**ppf, "entry_type": "interest", "entry_date": "2026-03-31", "amount": 10650.75})
    insert(service, "nps_nav_latest", {"scheme_code": nps_codes[0], "nav": "55.1949", "nav_date": "2026-11-06"})
    nps = {"owner_id": user_a.id, "portfolio_id": portfolio["id"], "account": "Pytest PRAN"}
    insert(service, "nps_holdings", {**nps, "scheme_class": "E", "scheme_code": nps_codes[0], "scheme_name": "E", "units": "100.5"})
    insert(service, "nps_holdings", {**nps, "scheme_class": "G", "scheme_code": nps_codes[1], "scheme_name": "G", "units": 7})
    fd = {"owner_id": user_a.id, "portfolio_id": portfolio["id"], "bank": "Pytest Bank"}
    insert(service, "fixed_deposits", {**fd, "start_date": "2000-07-01", "maturity_date": "2001-07-01", "principal": 100000, "rate": 7})
    insert(service, "fixed_deposits", {**fd, "start_date": "1999-01-01", "maturity_date": "2000-01-01", "principal": 50000, "rate": 6, "compounding": "yearly"})

    owner = {"owner_id": user_a.id}
    equity = {**owner, "portfolio_id": portfolio["id"]}
    company = insert(service, "equity_securities", {
        **owner, "name": "Private issuer", "market": "PRIVATE", "currency": "INR",
        "private_price": 100, "private_price_date": "2001-01-01",
    })
    grant = insert(service, "equity_grants", {
        **equity, "security_id": company["id"], "kind": "RSU", "label": "Snapshot award",
        "granted_on": "2000-01-01", "quantity": 20,
    })
    lot = insert(service, "equity_events", {
        **equity, "grant_id": grant["id"], "kind": "vest", "occurred_on": "2000-08-04",
        "allotted_on": "2000-08-04", "quantity": 10, "tax_units": 2,
        "fmv": 85, "currency": "INR", "fx": 1,
    })
    sale = insert(service, "equity_sales", {
        **equity, "security_id": company["id"], "sold_on": "2000-12-31",
        "price": 110, "currency": "INR", "fx": 1,
    })
    insert(service, "equity_sale_lots", {
        **equity, "sale_id": sale["id"], "event_id": lot["id"], "quantity": 3,
    })

    day = date(2001, 1, 1)  # a date no real snapshot uses, so other users' history is untouched
    try:
        snapshot.work(service, today=day)
        snapshot.work(service, today=day)  # idempotent: replaces the row
        mine = rows(service, "portfolio_snapshots", portfolio_id=f"eq.{portfolio['id']}", snap_date="eq.2001-01-01")
        assert len(mine) == 1
        assert Decimal(str(mine[0]["savings"])) == Decimal("1234.5")
        assert Decimal(str(mine[0]["card_dues"])) == Decimal(400)
        assert Decimal(str(mine[0]["pf_balance"])) == Decimal("2500.25")  # pension left out
        assert Decimal(str(mine[0]["ppf_balance"])) == Decimal("160650.75")
        assert Decimal(str(mine[0]["nps_value"])) == Decimal("5547.09")  # G has no NAV yet
        assert Decimal(str(mine[0]["fd_value"])) == Decimal("156560.15")  # 184 of 365 days; one matured
        assert mine[0]["rsu_esop_value"] == 500
        assert mine[0]["espp_value"] == 0
        assert mine[0]["owner_id"] == user_a.id
    finally:
        service.delete("portfolio_snapshots", snap_date="eq.2001-01-01")
        service.delete("equity_sales", id=f"eq.{sale['id']}").raise_for_status()
        service.delete("equity_events", id=f"eq.{lot['id']}").raise_for_status()
        service.delete("equity_grants", id=f"eq.{grant['id']}").raise_for_status()
        service.delete("equity_securities", id=f"eq.{company['id']}").raise_for_status()


# ---- backup, keepalive, run_job ----


def test_backup_encrypts_every_owner_table(service: SupabaseRest, monkeypatch: pytest.MonkeyPatch, tmp_path) -> None:  # noqa: ANN001
    captured: dict[str, Any] = {}

    def fake_encrypt(plaintext: bytes, recipient: str, out) -> None:  # noqa: ANN001
        captured.update(data=json.loads(plaintext), recipient=recipient, out=out)

    monkeypatch.setenv("BACKUP_AGE_RECIPIENT", "age1pytestrecipient")
    monkeypatch.setenv("BACKUP_DIR", str(tmp_path))
    monkeypatch.setattr(backup, "encrypt", fake_encrypt)
    summary = backup.work(service)
    assert set(captured["data"]["tables"]) == set(backup.TABLES)
    assert captured["recipient"] == "age1pytestrecipient"
    assert summary["file"].endswith(".json.age")
    assert not any(tmp_path.iterdir())  # nothing unencrypted was written


def test_backup_needs_a_recipient(service: SupabaseRest, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BACKUP_AGE_RECIPIENT", "not-a-key")
    with pytest.raises(joblib.JobError, match="age public key"):
        backup.work(service)


def test_run_job_records_success_and_failure(service: SupabaseRest, target, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: ANN001
    monkeypatch.setenv("SUPABASE_URL", target.url)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", target.service_key)
    job = f"pytest-{random.randrange(10**9)}"
    # Scope the runner's global cleanup to this test's rows, even on a shared stack.
    request = SupabaseRest.request

    def scoped_request(db: SupabaseRest, method: str, path: str, **kwargs: Any) -> Response:
        if method == "DELETE" and path == "/rest/v1/job_runs":
            kwargs["params"]["job"] = f"eq.{job}"
        return request(db, method, path, **kwargs)

    monkeypatch.setattr(SupabaseRest, "request", scoped_request)
    cutoff = datetime.now(UTC) - timedelta(hours=72)

    def seed_run(start: datetime) -> None:
        insert(service, "job_runs", {"job": job, "status": "failure", "started_at": start.isoformat()})

    try:
        seed_run(cutoff - timedelta(minutes=1))
        seed_run(cutoff + timedelta(minutes=1))
        assert joblib.run_job(job, keepalive.work) == 0

        assert len(rows(service, "job_runs", job=f"eq.{job}")) == 2
        seed_run(cutoff - timedelta(minutes=1))

        def boom(db: SupabaseRest) -> dict[str, Any]:
            raise joblib.JobError("source is down")

        assert joblib.run_job(job, boom) == 1
        runs = rows(service, "job_runs", job=f"eq.{job}", order="id")
        assert datetime.fromisoformat(runs.pop(0)["started_at"]) == cutoff + timedelta(minutes=1)
        assert [r["status"] for r in runs] == ["success", "failure"]
        assert json.loads(runs[0]["message"]) == {"ok": True}
        assert runs[1]["message"] == "source is down"
        assert all(r["finished_at"] for r in runs)
    finally:
        service.delete("job_runs", job=f"eq.{job}")


@pytest.mark.parametrize("failure", [RequestException("private detail"), Mock(status_code=403)])
def test_cleanup_failure_warns_without_failing_job(
    failure: RequestException | Mock, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    db = Mock(spec=SupabaseRest)
    db.insert.return_value.status_code = 201
    db.request.side_effect = [failure]
    monkeypatch.setattr(joblib, "service_client", lambda: db)

    assert joblib.run_job("pytest", lambda _: {}) == 0
    warning = capsys.readouterr().err
    assert "job_runs cleanup" in warning
    assert "private detail" not in warning


def test_run_job_needs_configuration(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    assert joblib.run_job("pytest-unconfigured", keepalive.work) == 1


@pytest.mark.skipif(
    not (shutil.which("age") and shutil.which("age-keygen")), reason="age is not installed"
)
def test_backup_round_trips_through_age(tmp_path) -> None:  # noqa: ANN001
    key = tmp_path / "key.txt"
    subprocess.run(["age-keygen", "-o", str(key)], check=True, capture_output=True)
    recipient = next(
        line.split(": ", 1)[1] for line in key.read_text().splitlines() if "public key" in line
    )
    out = tmp_path / "b.json.age"
    backup.encrypt(b'{"tables": {}}', recipient, out)
    assert b"tables" not in out.read_bytes()
    plain = subprocess.run(
        ["age", "--decrypt", "--identity", str(key), str(out)], check=True, capture_output=True
    ).stdout
    assert json.loads(plain) == {"tables": {}}


def _git(*args: str) -> str:
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout.strip()


@pytest.fixture
def backup_repo(tmp_path, monkeypatch: pytest.MonkeyPatch):  # noqa: ANN001, ANN201
    """A bare remote and its checkout, with the export and encryption faked."""
    remote, checkout = tmp_path / "remote.git", tmp_path / "checkout"
    _git("init", "--quiet", "--bare", "--initial-branch=main", str(remote))
    _git("clone", "--quiet", str(remote), str(checkout))
    _git("-C", str(checkout), "checkout", "--quiet", "-B", "main")
    monkeypatch.setenv("BACKUP_AGE_RECIPIENT", "age1test")
    monkeypatch.setenv("BACKUP_DIR", str(checkout))
    monkeypatch.setenv("BACKUP_PUSH", "1")
    monkeypatch.setattr(backup, "export", lambda _db: {"tables": {}})
    monkeypatch.setattr(backup, "encrypt", lambda _plain, _to, out: out.write_bytes(os.urandom(16)))
    return remote, checkout


def test_backup_is_pushed_and_a_rerun_replaces_the_day(backup_repo) -> None:  # noqa: ANN001
    remote, checkout = backup_repo
    (checkout / "stray.txt").write_text("not a backup")
    name = backup.work(None)["file"]  # type: ignore[arg-type]
    backup.work(None)  # type: ignore[arg-type]
    assert _git("-C", str(remote), "ls-tree", "--name-only", "main") == name
    assert _git("-C", str(remote), "rev-list", "--count", "main") == "2"


def test_backup_fails_when_the_push_does(backup_repo) -> None:  # noqa: ANN001
    remote, _ = backup_repo
    remote.rename(remote.with_name("gone.git"))
    with pytest.raises(JobError, match="git could not save the backup"):
        backup.work(None)  # type: ignore[arg-type]


def test_backup_push_needs_its_own_checkout(backup_repo, tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: ANN001
    monkeypatch.setenv("BACKUP_DIR", str(tmp_path))
    with pytest.raises(JobError, match="checkout of the private backup repo"):
        backup.work(None)  # type: ignore[arg-type]


def test_backup_encrypt_surfaces_age_stderr(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(backup.shutil, "which", lambda _cmd: "/usr/bin/age")
    monkeypatch.setattr(
        backup.subprocess,
        "run",
        lambda *_a, **_kw: subprocess.CompletedProcess([], 1, stdout=b"", stderr=b"age: error: bad recipient\n"),
    )
    with pytest.raises(joblib.JobError, match=r"exit 1.*bad recipient"):
        backup.encrypt(b"{}", "age1invalid", tmp_path / "out.age")


def test_fetch_all_pages_owner_rows_past_api_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    from requests import Response

    offsets: list[int] = []

    def request(_client: SupabaseRest, method: str, path: str, *, params: dict[str, str]) -> Response:
        assert method == "GET"
        assert path == "/rest/v1/equity_events"
        assert params["order"] == "id"
        assert params["owner_id"] == "eq.owner"
        start = int(params["offset"])
        offsets.append(start)
        end = min(start + int(params["limit"]), 1100)
        response = Response()
        response.status_code = 200
        response._content = json.dumps([{"id": i} for i in range(start, end)]).encode()
        return response

    monkeypatch.setattr(SupabaseRest, "request", request)
    client = SupabaseRest("http://127.0.0.1:1", "test")
    result = joblib.fetch_all(client, "equity_events", page_by="id", owner_id="eq.owner")
    assert offsets == [0, 500, 1000]
    assert len(result) == 1100
    assert result[-1]["id"] == 1099


def test_snapshot_work_mocked(monkeypatch: pytest.MonkeyPatch) -> None:
    from datetime import UTC, date, datetime, timedelta
    from requests import Response
    from jobs import snapshot

    tables: dict[str, list[dict[str, Any]]] = {
        "portfolios": [{"id": "p1", "owner_id": "o1"}],
        "credit_cards": [{"id": "c1", "portfolio_id": "p1"}],
        "card_bills": [{"card_id": "c1", "amount": 500, "paid_amount": 100}],
        "mf_holdings": [{"portfolio_id": "p1", "scheme_code": "1001", "units": 10, "invested": "400"}],
        "v_net_worth_positions": [],
        "v_net_worth_wallets": [{"portfolio_id": "p1", "balance": "12.051"}],
        "v_equity_lots": [],
        "v_espp_lots": [],
        "v_espp_wallet_values": [],
        "savings_accounts": [{"portfolio_id": "p1", "balance": 1000}],
        "pf_entries": [],
        "ppf_entries": [],
        "nps_holdings": [],
        "fixed_deposits": [],
        "mf_nav_latest": [{"scheme_code": "1001", "nav": 50}],
        "stock_price_latest": [],
        "fx_latest": [{"pair": "USDINR", "rate": "90.5"}],
        "nps_nav_latest": [],
    }
    posted: list[list[dict[str, Any]]] = []
    post_status = 201

    def request(
        _client: SupabaseRest,
        method: str,
        path: str,
        *,
        params: dict[str, str] | None = None,  # noqa: ARG001
        json: Any = None,
        prefer: str | None = None,  # noqa: ARG001
    ) -> Response:
        table = path.removeprefix("/rest/v1/")
        resp = Response()
        if method == "GET":
            resp.status_code = 200
            resp._content = globals()["json"].dumps(tables.get(table, [])).encode()
        else:
            resp.status_code = post_status
            posted.append(json)
        return resp

    monkeypatch.setattr(SupabaseRest, "request", request)
    client = SupabaseRest("http://127.0.0.1:1", "test")
    summary = snapshot.work(client, today=date(2026, 12, 1))
    assert summary == {"rows": 1, "snap_date": "2026-12-01"}
    assert posted[0][0]["foreign_wallet_value"] == "1090.62"
    assert posted[0][0]["mf_value"] == "500.00"
    assert posted[0][0]["mf_invested"] == "400.00"
    assert posted[0][0]["savings"] == "1000.00"
    assert posted[0][0]["card_dues"] == "400.00"

    post_status = 500
    with pytest.raises(joblib.JobError, match="HTTP 500"):
        snapshot.work(client, today=date(2026, 12, 1))
