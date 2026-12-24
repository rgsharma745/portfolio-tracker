"""Past prices and rates for Schedule FA: parsing the sources, and the job on the local database."""

from __future__ import annotations

import json
import random
from collections.abc import Iterator
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import pytest

from jobs import fetch_fa_data as job
from jobs.providers import (
    History,
    parse_frankfurter_year,
    parse_sbi_rates,
    parse_yahoo_history,
)
from lib.jobs import JobError
from lib.supabase_rest import SupabaseRest

from .conftest import AuthUser, _make_user

TODAY = date(2026, 3, 1)


def stamp(day: str) -> int:
    return int(datetime.fromisoformat(f"{day}T14:30:00").replace(tzinfo=UTC).timestamp())


def chart(days: dict[str, float | None], splits: dict[str, tuple[int, int]] | None = None) -> dict:
    return {"chart": {"result": [{
        "meta": {"gmtoffset": -18000, "longName": "Sample Networks", "instrumentType": "EQUITY"},
        "timestamp": [stamp(d) for d in days],
        "indicators": {"quote": [{"close": list(days.values())}]},
        **({"events": {"splits": {
            str(stamp(d)): {"date": stamp(d), "numerator": n, "denominator": m}
            for d, (n, m) in splits.items()
        }}} if splits else {}),
    }]}}


def test_history_undoes_the_split_adjustment_before_each_split() -> None:
    history = parse_yahoo_history(chart(
        {"2024-06-06": 10.0, "2024-06-10": 12.5, "2024-06-11": None, "2025-01-02": 30.0},
        {"2024-06-10": (10, 1), "2025-01-02": (1, 2)},
    ))
    assert history is not None
    assert history.closes == {
        date(2024, 6, 6): Decimal("50"),     # 10 x 10 x 1/2
        date(2024, 6, 10): Decimal("6.25"),  # the day of the split already trades in new shares
        date(2025, 1, 2): Decimal("30"),
    }
    assert history.splits == {date(2024, 6, 10): Decimal(10), date(2025, 1, 2): Decimal("0.5")}
    assert (history.name, history.instrument_type) == ("Sample Networks", "EQUITY")


@pytest.mark.parametrize("payload", [
    {}, {"chart": {"result": None}}, chart({}), chart({"2024-01-02": None}),
    chart({"2024-01-02": 1.0}, {"2024-01-02": (1, 0)}),
])
def test_history_rejects_empty_or_broken_answers(payload: dict) -> None:
    assert parse_yahoo_history(payload) is None


def test_sbi_rates_use_the_buying_rate_and_skip_zero_days() -> None:
    text = (
        "DATE,PDF FILE,TT BUY,TT SELL\n"
        "2020-01-04 09:00,a.pdf,0.00,0.00\n"
        "2025-12-30 09:00,b.pdf,89.40,90.25\n"
        "2025-12-31 09:00,c.pdf,89.47,90.32\n"
        "bad,d.pdf,1,1\n"
    )
    assert parse_sbi_rates(text) == {
        date(2025, 12, 30): Decimal("89.40"), date(2025, 12, 31): Decimal("89.47"),
    }


def test_reference_rates() -> None:
    assert parse_frankfurter_year({"rates": {"2019-12-31": {"INR": 71.378}}}) == {
        date(2019, 12, 31): Decimal("71.378")
    }
    assert parse_frankfurter_year({"message": "not found"}) == {}


@pytest.fixture
def symbols(service: SupabaseRest) -> Iterator[list[str]]:
    tag = f"{random.randrange(10**6):06d}"
    picked = [f"FA{kind}{tag}" for kind in ("T", "G", "E", "N")]
    yield picked
    for symbol in picked:
        service.delete("fa_prices", symbol=f"eq.{symbol}")


@pytest.fixture
def owner(service: SupabaseRest, anon: SupabaseRest) -> Iterator[AuthUser]:
    yield from _make_user(service, anon)


@pytest.fixture
def ledger(service: SupabaseRest, owner: AuthUser, symbols: list[str]) -> None:
    def add(table: str, **row: Any) -> str:
        response = service.insert(table, {"owner_id": owner.id, **row})
        assert response.status_code == 201, response.text
        return str(response.json()[0]["id"])

    traded, granted, espp, new = symbols
    p = add("portfolios", name=f"pytest-fa-{traded}")
    for number, (symbol, day) in enumerate(((traded, "2024-05-01"), (traded, "2023-02-01"), (new, "2026-02-02"))):
        add("foreign_trades", portfolio_id=p, entry_date=day, side="buy", symbol=symbol, quantity=1,
            price=10, amount=10, commission=0, sequence_no=number)
    company = add("equity_securities", name="Sample", symbol=granted)
    grant = add("equity_grants", portfolio_id=p, security_id=company, kind="RSU", label="G",
                granted_on="2023-01-01", quantity=10)
    add("equity_events", portfolio_id=p, grant_id=grant, kind="vest", occurred_on="2024-06-01",
        allotted_on="2024-06-01", quantity=5, fmv=10, currency="USD", fx=83)
    employer = add("equity_securities", name="Sample two", symbol=espp)
    wallet = add("espp_wallets", portfolio_id=p, security_id=employer, currency="INR", mode="pooled",
                 tracked_from="2026-01-01")
    offering = add("espp_offerings", portfolio_id=p, wallet_id=wallet, label="O",
                   starts_on="2024-01-01", ends_on="2025-12-31")
    add("espp_purchases", portfolio_id=p, wallet_id=wallet, offering_id=offering,
        purchased_on="2025-06-30", delivered_on="2025-06-30", quantity=1, price=10, currency="USD")


def test_first_acquired_covers_trades_vests_and_purchases(
    service: SupabaseRest, ledger: None, symbols: list[str]
) -> None:
    found = job.first_acquired(service)
    assert [found[s] for s in symbols] == [
        date(2023, 2, 1), date(2024, 6, 1), date(2025, 6, 30), date(2026, 2, 2),
    ]


@pytest.fixture
def only_ours(monkeypatch: pytest.MonkeyPatch, symbols: list[str]) -> None:
    """Other tests' and the seed's holdings must not decide what this run fetches."""
    whole = job.first_acquired
    monkeypatch.setattr(
        job, "first_acquired", lambda db: {s: d for s, d in whole(db).items() if s in symbols}
    )


def test_job_stores_each_year_and_is_safe_to_rerun(
    service: SupabaseRest, ledger: None, only_ours: None, symbols: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    traded, granted, espp, new = symbols
    stored: dict[str, list[dict[str, Any]]] = {}
    real = job._upsert

    # Rates are shared by every ticker: check what would be written without replacing them.
    def upsert(db: SupabaseRest, table: str, key: str, rows: list[dict[str, Any]]) -> None:
        if table == "fa_rates":
            stored["fa_rates"] = rows
        else:
            real(db, table, key, rows)

    monkeypatch.setattr(job, "_upsert", upsert)
    asked: dict[str, tuple[date, date]] = {}

    def history(ratio: int):
        def fetch(symbol: str, first: date, last: date) -> History | None:
            asked[symbol] = (first, last)
            if symbol == espp:
                return None
            closes = {date(y, 12, 31): Decimal(100 * ratio) for y in range(first.year, 2026)}
            closes |= {date(2026, 2, 27): Decimal(8), TODAY: Decimal(9)}
            return History(closes, {date(2026, 2, 1): Decimal(ratio)}, "Sample", "ETF")
        return fetch

    def run(ratio: int) -> dict[str, Any]:
        return job.work(
            service, today=TODAY, history=history(ratio),
            sbi=lambda: {date(y, 12, 31): Decimal("80.5") for y in range(2023, 2027)},
            reference=lambda year: {date(year, 12, 30): Decimal("75.1")},
        )

    summary = run(1)
    assert summary == {"tickers": 3, "missing": 1, "years": 5, "estimated_years": 1}
    assert not any(symbol in json.dumps(summary) for symbol in symbols)
    # Read to today so later splits are known.
    assert asked[traded] == (date(2023, 1, 1), TODAY)
    assert asked[new] == (date(2026, 1, 1), TODAY)

    def rows(symbol: str) -> list[dict[str, Any]]:
        return service.select("fa_prices", symbol=f"eq.{symbol}", order="year").json()

    assert [r["year"] for r in rows(traded)] == [2023, 2024, 2025, 2026]
    assert [r["year"] for r in rows(granted)] == [2024, 2025, 2026]
    # Today's price may still move, so the running year ends at the last finished day.
    assert [r["closes"] for r in rows(new)] == [{"2026-02-27": 8}]
    assert rows(espp) == []
    assert rows(traded)[0]["closes"] == {"2023-12-31": 100}
    assert [(r["year"], r["source"]) for r in stored["fa_rates"]] == [
        (2022, "reference"), (2023, "sbi"), (2024, "sbi"), (2025, "sbi"), (2026, "sbi"),
    ]

    run(2)
    again = rows(traded)
    assert [r["year"] for r in again] == [2023, 2024, 2025, 2026]
    assert again[0]["closes"] == {"2023-12-31": 200}
    assert again[0]["splits"] == [{"date": "2026-02-01", "ratio": 2}]


def test_job_fails_without_prices_and_never_names_a_ticker(
    service: SupabaseRest, ledger: None, only_ours: None, symbols: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(job, "_upsert", lambda *_: None)
    with pytest.raises(JobError) as failure:
        job.work(service, today=TODAY, history=lambda *_: None,
                 sbi=lambda: {}, reference=lambda year: {date(year, 1, 1): Decimal(70)})
    assert not any(symbol in str(failure.value) for symbol in symbols)


def test_rates_missing_for_a_year_is_a_failure() -> None:
    with pytest.raises(JobError, match="2019"):
        job.rate_rows(range(2019, 2021), {}, lambda _: {})


def test_running_year_may_have_no_rate_yet() -> None:
    rows = job.rate_rows(range(2025, 2027), {date(2025, 12, 31): Decimal(80)}, lambda _: {}, running=2026)
    assert [row["year"] for row in rows] == [2025]
