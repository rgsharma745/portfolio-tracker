"""Market-data sources behind one small interface, so a source can be swapped in one place.

- India stocks: NSE's official daily bhavcopy (one CSV with every closing price).
- US stocks and RSUs, and for India the fallback and the live price during market hours:
  Yahoo Finance (public US quotes with extended hours, and the chart endpoint as fallback).
- USD/INR: Frankfurter (European Central Bank reference rate), Yahoo as the fallback.

Every source returns only the symbols asked for.
"""

from __future__ import annotations

import csv
import io
import json
import re
import zipfile
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Protocol
from urllib.parse import quote as quote_path_segment
from zoneinfo import ZoneInfo

import requests

from lib import http
from lib.archive import read_member


@dataclass(frozen=True)
class Quote:
    price: Decimal
    price_date: date
    source: str


class PriceProvider(Protocol):
    name: str

    def fetch(self, symbols: set[str], today: date) -> dict[str, Quote]:
        """Latest close for each symbol it can find; unknown symbols are left out."""
        ...


# ---- NSE bhavcopy ----

BHAVCOPY_URL = (
    "https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_{yyyymmdd}_F_0000.csv.zip"
)
# Equity series, in order of preference when a symbol trades in more than one.
EQUITY_SERIES = ("EQ", "BE", "BZ", "SM", "ST")
# The CSV inside is a few MB; anything far larger is not a bhavcopy.
MAX_BHAVCOPY_BYTES = 64 * 1024 * 1024


def parse_bhavcopy(text: str, symbols: set[str]) -> dict[str, Quote]:
    best: dict[str, tuple[int, Quote]] = {}
    for row in csv.DictReader(io.StringIO(text)):
        symbol = (row.get("TckrSymb") or "").strip().upper()
        series = (row.get("SctySrs") or "").strip().upper()
        if symbol not in symbols or series not in EQUITY_SERIES:
            continue
        try:
            price = Decimal(row["ClsPric"])
            day = date.fromisoformat(row["TradDt"].strip())
        except (InvalidOperation, ValueError, KeyError):
            continue
        rank = EQUITY_SERIES.index(series)
        if price.is_finite() and price > 0 and (symbol not in best or rank < best[symbol][0]):
            best[symbol] = (rank, Quote(price, day, "nse"))
    return {s: q for s, (_, q) in best.items()}


class NseBhavcopy:
    """The most recent bhavcopy on or before today (looks back over weekends and holidays)."""

    name = "nse"

    def __init__(self, session: requests.Session | None = None, lookback_days: int = 7) -> None:
        self.http = session or http.session()
        self.lookback_days = lookback_days

    def fetch(self, symbols: set[str], today: date) -> dict[str, Quote]:
        if not symbols:
            return {}
        for back in range(self.lookback_days):
            day = today - timedelta(days=back)
            resp = self.http.get(
                BHAVCOPY_URL.format(yyyymmdd=day.strftime("%Y%m%d")), timeout=http.TIMEOUT
            )
            if resp.status_code == 404:
                continue  # not a trading day, or not published yet
            resp.raise_for_status()
            with zipfile.ZipFile(io.BytesIO(resp.content)) as archive:
                names = archive.namelist()
                if not names:
                    raise zipfile.BadZipFile("The bhavcopy ZIP is empty")
                text = read_member(archive, names[0], MAX_BHAVCOPY_BYTES).decode("utf-8-sig")
            return parse_bhavcopy(text, symbols)
        return {}


# ---- Yahoo Finance ----

YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
YAHOO_QUOTE_URL = "https://finance.yahoo.com/quote/{symbol}/"
YAHOO_PAGE_DATA = re.compile(
    r"<script\b[^>]*\bdata-sveltekit-fetched\b[^>]*>(.*?)</script>", re.DOTALL
)
NEW_YORK = ZoneInfo("America/New_York")


_YAHOO_SESSIONS = (
    ("regular", "yahoo"),
    ("pre", "yahoo-pre-market"),
    ("post", "yahoo-after-hours"),
    ("overnight", "yahoo-overnight"),
)


def _extract_yahoo_rows(data: str) -> list[dict]:
    if "quoteResponse" not in data:
        return []
    try:
        rows = json.loads(json.loads(data)["body"])["quoteResponse"]["result"]
    except (KeyError, ValueError, TypeError):
        return []
    return [row for row in rows if isinstance(row, dict)] if isinstance(rows, list) else []


def _latest_row_quote(row: dict, current: tuple[float, Quote] | None) -> tuple[float, Quote] | None:
    newest = current
    for session, source in _YAHOO_SESSIONS:
        price = _yahoo_raw(row.get(f"{session}MarketPrice"))
        stamp = _yahoo_raw(row.get(f"{session}MarketTime"))
        if not isinstance(stamp, int | float):
            continue
        quote = _yahoo_quote(price, stamp, NEW_YORK, source)
        if quote and (newest is None or stamp > newest[0]):
            newest = (stamp, quote)
    return newest


def parse_yahoo_us_quote(page: str, symbol: str) -> Quote | None:
    """Read the requested symbol's timestamped trades from the public quote page's JSON."""
    newest: tuple[float, Quote] | None = None
    for script in YAHOO_PAGE_DATA.finditer(page):
        for row in _extract_yahoo_rows(script[1]):
            if row.get("symbol") == symbol:
                newest = _latest_row_quote(row, newest)
    return newest[1] if newest else None


def _yahoo_raw(value: object) -> object:
    return value.get("raw") if isinstance(value, dict) else value


def parse_yahoo_chart(payload: dict) -> Quote | None:
    """
    The latest price, dated in the exchange's own time zone: `regularMarketPrice` (live
    during market hours, the close after it), else the last daily close in the chart.
    """
    try:
        result = payload["chart"]["result"][0]
        meta = result["meta"]
        offset = int(meta.get("gmtoffset", 0))
        stamps = result.get("timestamp") or []
        closes = result["indicators"]["quote"][0].get("close") or []
    except (KeyError, IndexError, TypeError, AttributeError):
        return None
    candle: Quote | None = None
    for stamp, close in reversed(list(zip(stamps, closes, strict=False))):
        if close is not None:
            candle = _yahoo_quote(close, stamp, offset)
            break
    live = _yahoo_quote(meta.get("regularMarketPrice"), meta.get("regularMarketTime"), offset)
    if live and (candle is None or live.price_date >= candle.price_date):
        return live
    return candle


def _yahoo_quote(
    price: object, stamp: object, timezone: int | ZoneInfo, source: str = "yahoo"
) -> Quote | None:
    if price is None or not isinstance(stamp, int | float):
        return None
    try:
        value = Decimal(str(price))
        if isinstance(timezone, int):
            traded = datetime.fromtimestamp(stamp + timezone, UTC)
        else:
            traded = datetime.fromtimestamp(stamp, timezone)
    except (InvalidOperation, ValueError, OverflowError, OSError):
        return None
    if not value.is_finite() or value <= 0:
        return None
    return Quote(value, traded.date(), source)


MAX_WORKERS = 4


def _fetch_concurrent(
    symbols: set[str], fetch_one: Callable[[str], Quote | None]
) -> dict[str, Quote]:
    """Fetch quotes for `symbols` using a bounded thread pool when there are multiple."""
    ordered = [s for s in sorted(symbols) if s not in {"", ".", ".."}]
    if not ordered:
        return {}
    if len(ordered) == 1:
        quote = fetch_one(ordered[0])
        return {ordered[0]: quote} if quote else {}
    with ThreadPoolExecutor(max_workers=min(MAX_WORKERS, len(ordered))) as pool:
        results = pool.map(fetch_one, ordered)
    return {symbol: quote for symbol, quote in zip(ordered, results, strict=True) if quote}


class YahooChart:
    """One request per symbol. `suffix` maps our symbol to Yahoo's (".NS" for NSE)."""

    name = "yahoo"

    def __init__(self, suffix: str = "", session: requests.Session | None = None) -> None:
        self.suffix = suffix
        self.http = session or http.session()

    def _fetch_one(self, symbol: str, today: date) -> Quote | None:
        ticker = f"{symbol}{self.suffix}"
        if ticker in {"", ".", ".."}:
            return None
        try:
            resp = self.http.get(
                YAHOO_CHART_URL.format(symbol=quote_path_segment(ticker, safe="")),
                params={"range": "5d", "interval": "1d"},
                timeout=http.TIMEOUT,
            )
            if resp.status_code == 404:
                return None
            resp.raise_for_status()
            payload = resp.json()
        except (requests.RequestException, ValueError):
            return None  # one symbol failing must not stop the others; it is reported missing
        quote = parse_yahoo_chart(payload)
        return quote if quote and quote.price_date <= today else None

    def fetch(self, symbols: set[str], today: date) -> dict[str, Quote]:
        return _fetch_concurrent(symbols, lambda s: self._fetch_one(s, today))


class YahooUS:
    """Latest US quote, with a daily chart fallback when the quote page is unavailable."""

    name = "yahoo"

    def __init__(self, session: requests.Session) -> None:
        self.http = session
        self.chart = YahooChart(session=session)

    def _fetch_one(self, symbol: str, today: date) -> Quote | None:
        try:
            ticker = quote_path_segment(symbol, safe="")
            response = http.get(self.http, YAHOO_QUOTE_URL.format(symbol=ticker))
        except requests.RequestException:
            return None
        quote = parse_yahoo_us_quote(response.text, symbol)
        return quote if quote and quote.price_date <= today else None

    def fetch(self, symbols: set[str], today: date) -> dict[str, Quote]:
        quotes = _fetch_concurrent(symbols, lambda s: self._fetch_one(s, today))
        return quotes | self.chart.fetch(symbols - quotes.keys(), today)


@dataclass(frozen=True)
class History:
    """Daily closes as traded on each day, and every split in the range (new shares per old)."""

    closes: dict[date, Decimal]
    splits: dict[date, Decimal]
    name: str | None
    instrument_type: str | None


def _as_traded(quote: Quote, splits: dict[date, Decimal]) -> Decimal:
    price = quote.price
    for day, ratio in splits.items():
        if day > quote.price_date:
            price *= ratio
    return price


def parse_yahoo_history(payload: dict) -> History | None:
    """
    Yahoo restates old closes for later splits. Undo that, so a close is the price people
    actually traded at that day: multiply by every split that took effect after it.
    """
    try:
        result = payload["chart"]["result"][0]
        meta = result["meta"]
        offset = int(meta.get("gmtoffset", 0))
        stamps = result.get("timestamp") or []
        adjusted = result["indicators"]["quote"][0].get("close") or []
        events = (result.get("events") or {}).get("splits") or {}
        splits = {
            datetime.fromtimestamp(event["date"] + offset, UTC).date():
                Decimal(str(event["numerator"])) / Decimal(str(event["denominator"]))
            for event in events.values()
        }
    except (KeyError, IndexError, TypeError, AttributeError, ValueError, ArithmeticError):
        return None
    if any(not ratio.is_finite() or ratio <= 0 for ratio in splits.values()):
        return None
    closes: dict[date, Decimal] = {}
    for stamp, close in zip(stamps, adjusted, strict=False):
        quote = _yahoo_quote(close, stamp, offset)
        if quote is None:
            continue
        closes[quote.price_date] = round(_as_traded(quote, splits), 6)
    if not closes:
        return None
    name = meta.get("longName") or meta.get("shortName")
    return History(closes, splits, name, meta.get("instrumentType"))


def fetch_yahoo_history(
    session: requests.Session, symbol: str, first: date, last: date
) -> History | None:
    """Daily history from `first` through `last`, or None when Yahoo does not have it."""
    start = datetime(first.year, first.month, first.day, tzinfo=UTC)
    end = datetime(last.year, last.month, last.day, tzinfo=UTC) + timedelta(days=1)
    try:
        response = http.get(
            session,
            YAHOO_CHART_URL.format(symbol=quote_path_segment(symbol, safe="")),
            period1=str(int(start.timestamp())),
            period2=str(int(end.timestamp())),
            interval="1d",
            events="split",
        )
        return parse_yahoo_history(response.json())
    except (requests.RequestException, ValueError):
        return None  # reported as missing; one ticker must not stop the others


# ---- USD/INR ----

FRANKFURTER_URL = "https://api.frankfurter.dev/v1/latest"


def parse_frankfurter(payload: dict) -> Quote | None:
    try:
        rate = Decimal(str(payload["rates"]["INR"]))
        day = date.fromisoformat(payload["date"])
    except (KeyError, InvalidOperation, ValueError, TypeError):
        return None
    return Quote(rate, day, "frankfurter") if rate.is_finite() and rate > 0 else None


def fetch_usd_inr(session: requests.Session, today: date) -> Quote | None:
    """Frankfurter first; Yahoo's USDINR=X if that fails."""
    try:
        resp = http.get(session, FRANKFURTER_URL, base="USD", symbols="INR")
        quote = parse_frankfurter(resp.json())
        if quote:
            return quote
    except requests.RequestException:
        pass
    yahoo = YahooChart(session=session).fetch({"INR=X"}, today).get("INR=X")
    return Quote(yahoo.price, yahoo.price_date, "yahoo") if yahoo else None


# ---- USD/INR, past years ----

# A community archive of the PDF SBI publishes each working day (SBI keeps no history itself).
SBI_RATES_URL = (
    "https://raw.githubusercontent.com/sahilgupta/sbi-fx-ratekeeper/main/"
    "csv_files/SBI_REFERENCE_RATES_USD.csv"
)
FRANKFURTER_YEAR_URL = "https://api.frankfurter.dev/v1/{year}-01-01..{year}-12-31"


def parse_sbi_rates(text: str) -> dict[date, Decimal]:
    """SBI's telegraphic transfer buying rate per day. Days without a card rate say 0."""
    rates: dict[date, Decimal] = {}
    for row in csv.DictReader(io.StringIO(text)):
        try:
            day = date.fromisoformat(row["DATE"].strip()[:10])
            rate = Decimal(row["TT BUY"].strip())
        except (InvalidOperation, ValueError, KeyError, AttributeError):
            continue
        if rate.is_finite() and rate > 0:
            rates[day] = rate
    return rates


def parse_frankfurter_year(payload: dict) -> dict[date, Decimal]:
    rates: dict[date, Decimal] = {}
    try:
        for day, values in payload["rates"].items():
            rate = Decimal(str(values["INR"]))
            if rate.is_finite() and rate > 0:
                rates[date.fromisoformat(day)] = rate
    except (KeyError, InvalidOperation, ValueError, TypeError, AttributeError):
        return {}
    return rates


def fetch_sbi_rates(session: requests.Session) -> dict[date, Decimal]:
    return parse_sbi_rates(http.get(session, SBI_RATES_URL).text)


def fetch_reference_year(session: requests.Session, year: int) -> dict[date, Decimal]:
    response = http.get(session, FRANKFURTER_YEAR_URL.format(year=year), base="USD", symbols="INR")
    return parse_frankfurter_year(response.json())
