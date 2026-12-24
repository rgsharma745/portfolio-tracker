"""Past prices and USD/INR rates for Schedule FA (docs/DATA_MODEL.md, "Schedule FA").

For every US ticker the owner has traded, been granted or bought through an ESPP: daily closes
as traded, from the year it was first acquired to the last finished trading day. For the same
years, and the one before (a lookup on 1 January needs the last rate of December): SBI's
telegraphic transfer buying rate, or a reference rate, marked as such, for years before the
SBI archive begins.

Everything is fetched and stored again on each run, so a later split is picked up and running
it twice changes nothing. GitHub's logs are public: prints counts only, never a ticker.

Run: `python -m jobs.fetch_fa_data` from scripts/.
"""

from __future__ import annotations

import sys
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

import requests

from jobs.providers import (
    MAX_WORKERS,
    History,
    fetch_reference_year,
    fetch_sbi_rates,
    fetch_yahoo_history,
)
from lib import http
from lib.jobs import JobError, fetch_all, run_job
from lib.supabase_rest import SupabaseRest

JOB = "fetch_fa_data"

NEW_YORK = ZoneInfo("America/New_York")

Rates = dict[date, Decimal]


def first_acquired(db: SupabaseRest) -> dict[str, date]:
    """US ticker -> the first day any of it was acquired."""
    first: dict[str, date] = {}

    def note(symbol: str, day: str) -> None:
        acquired = date.fromisoformat(day)
        first[symbol] = min(first.get(symbol, acquired), acquired)

    for trade in fetch_all(db, "foreign_trades", "id,symbol,entry_date", page_by="id", side="eq.buy"):
        note(trade["symbol"], trade["entry_date"])

    tickers = {
        s["id"]: str(s["symbol"]).strip().upper()
        for s in fetch_all(db, "equity_securities", "id,symbol", page_by="id", market="eq.US")
        if s["symbol"]
    }
    # What each vest or purchase belongs to: the grant's company, or the ESPP wallet's.
    sources = (
        ("equity_grants", "equity_events", "grant_id", "occurred_on"),
        ("espp_wallets", "espp_purchases", "wallet_id", "purchased_on"),
    )
    for parents, children, link, day in sources:
        company = {
            p["id"]: p["security_id"] for p in fetch_all(db, parents, "id,security_id", page_by="id")
        }
        for row in fetch_all(db, children, f"id,{link},{day}", page_by="id"):
            symbol = tickers.get(company.get(row[link], ""))
            if symbol:
                note(symbol, row[day])
    return first


def _upsert(db: SupabaseRest, table: str, key: str, rows: list[dict[str, Any]]) -> None:
    if not rows:
        return
    response = db.request(
        "POST", f"/rest/v1/{table}", params={"on_conflict": key}, json=rows,
        prefer="resolution=merge-duplicates,return=minimal",
    )
    if response.status_code not in (200, 201, 204):
        raise JobError(f"Could not store {table} (HTTP {response.status_code})")


def price_rows(symbol: str, history: History, today: date) -> list[dict[str, Any]]:
    """One row per year. Leaves out `today`: while the market is open its price is not a close."""
    closes = {day: close for day, close in history.closes.items() if day < today}
    splits = [
        {"date": day.isoformat(), "ratio": float(ratio)}
        for day, ratio in sorted(history.splits.items())
    ]
    years = sorted({day.year for day in closes})
    return [
        {
            "symbol": symbol,
            "year": year,
            "closes": {
                day.isoformat(): float(close)
                for day, close in sorted(closes.items()) if day.year == year
            },
            "splits": splits,
            "name": history.name,
            "instrument_type": history.instrument_type,
        }
        for year in years
    ]


def rate_rows(
    years: range, sbi: Rates, reference: Callable[[int], Rates], *, running: int | None = None
) -> list[dict[str, Any]]:
    """One row per year. The running year may have no rate yet, in its first days."""
    rows = []
    for year in years:
        rates = {day: rate for day, rate in sbi.items() if day.year == year}
        source = "sbi"
        if not rates:
            rates, source = reference(year), "reference"
        if not rates and year == running:
            continue
        if not rates:
            raise JobError(f"No USD/INR rates for {year}")
        rows.append({
            "year": year,
            "rates": {day.isoformat(): float(rate) for day, rate in sorted(rates.items())},
            "source": source,
        })
    return rows


def work(
    db: SupabaseRest,
    *,
    today: date | None = None,
    history: Callable[[str, date, date], History | None] | None = None,
    sbi: Callable[[], Rates] | None = None,
    reference: Callable[[int], Rates] | None = None,
) -> dict[str, Any]:
    day = today or datetime.now(UTC).astimezone(NEW_YORK).date()
    wanted = {s: d for s, d in first_acquired(db).items() if d <= day}
    if not wanted:
        return {"tickers": 0, "missing": 0, "years": 0, "estimated_years": 0}

    session = http.session()
    fetch = history or (lambda symbol, first, last: fetch_yahoo_history(session, symbol, first, last))

    def fetch_one(item: tuple[str, date]) -> list[dict[str, Any]]:
        symbol, acquired = item
        found = fetch(symbol, date(acquired.year, 1, 1), day)
        return price_rows(symbol, found, day) if found else []

    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        prices = list(pool.map(fetch_one, sorted(wanted.items())))

    years = range(min(d.year for d in wanted.values()) - 1, day.year + 1)
    try:
        rates = rate_rows(
            years,
            (sbi or (lambda: fetch_sbi_rates(session)))(),
            reference or (lambda year: fetch_reference_year(session, year)),
            running=day.year,
        )
    except requests.RequestException as e:
        raise JobError(f"Could not fetch past USD/INR rates ({type(e).__name__})") from None

    _upsert(db, "fa_rates", "year", rates)
    for rows in prices:
        _upsert(db, "fa_prices", "symbol,year", rows)

    missing = sum(1 for rows in prices if not rows)
    if missing == len(wanted):
        raise JobError(f"No past prices could be fetched for {len(wanted)} tickers")
    return {
        "tickers": len(wanted) - missing,
        "missing": missing,
        "years": len(rates),
        "estimated_years": sum(1 for row in rates if row["source"] == "reference"),
    }


if __name__ == "__main__":
    sys.exit(run_job(JOB, work))
