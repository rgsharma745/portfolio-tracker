"""Portfolio totals for the daily snapshot: the same formulas as web/src/app/core/calc.

Kept in step with the TypeScript by a shared fixture
(web/src/app/core/calc/fixtures/snapshot-case.json) that both test suites check.
Money uses Decimal; amounts are rounded to paise only when stored.

Rules (docs/DATA_MODEL.md): a holding without a price, or a USD holding without a USDINR
rate, is left out of value; RSU/ESOP and delivered ESPP shares are valued separately;
savings are summed; invested covers the same holdings as the value, so value - invested is the P&L;
card dues are the sum of max(amount - paid, 0) over bills with an amount; the PF balance is
employee + employer amounts over all PF rows (monthly and interest), pension left out; the
PPF balance is the sum of all PPF amounts (investments and interest); the NPS value is
units x NPS NAV over schemes with a NAV; the FD value is each FD's principal compounded to
today (to maturity once matured, the principal for a payout FD).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

Row = Mapping[str, Any]
ZERO = Decimal(0)
PAISE = Decimal("0.01")


def dec(value: Any) -> Decimal:
    """Decimal from a JSON number or string, via str to avoid float noise."""
    return ZERO if value is None else Decimal(str(value))


@dataclass(frozen=True)
class MarketData:
    navs: dict[str, Decimal]
    prices: dict[tuple[str, str], Decimal]
    usd_inr: Decimal | None
    nps_navs: dict[str, Decimal] = field(default_factory=dict)

    @classmethod
    def from_rows(
        cls,
        navs: Iterable[Row],
        prices: Iterable[Row],
        fx: Iterable[Row],
        nps_navs: Iterable[Row] = (),
    ) -> MarketData:
        rate = next((dec(r["rate"]) for r in fx if r["pair"] == "USDINR"), None)
        return cls(
            navs={str(r["scheme_code"]): dec(r["nav"]) for r in navs},
            prices={(str(r["market"]), str(r["symbol"])): dec(r["close"]) for r in prices},
            usd_inr=rate,
            nps_navs={str(r["scheme_code"]): dec(r["nav"]) for r in nps_navs},
        )


@dataclass(frozen=True)
class SnapshotValues:
    mf_value: Decimal
    india_stocks_value: Decimal
    us_stocks_value: Decimal
    rsu_esop_value: Decimal
    espp_value: Decimal
    foreign_wallet_value: Decimal
    espp_wallet_value: Decimal
    espp_pending_value: Decimal
    savings: Decimal
    card_dues: Decimal
    pf_balance: Decimal
    ppf_balance: Decimal
    nps_value: Decimal
    fd_value: Decimal
    mf_invested: Decimal
    india_stocks_invested: Decimal
    us_stocks_invested: Decimal
    espp_invested: Decimal | None  # None when the cost of a valued lot is unknown

    def rounded(self) -> dict[str, str | None]:
        """For storage: numeric(18,2) as strings."""
        return {
            k: None if v is None else str(v.quantize(PAISE, rounding=ROUND_HALF_UP))
            for k, v in self.__dict__.items()
        }


def _in(rows: Iterable[Row], portfolio_id: str) -> list[Row]:
    return [r for r in rows if r["portfolio_id"] == portfolio_id]


def _units_value(holdings: Iterable[Row], navs: Mapping[str, Decimal]) -> Decimal:
    total = ZERO
    for h in holdings:
        code = (h.get("scheme_code") or "").strip()
        nav = navs.get(code) if code else None
        if nav is not None:
            total += dec(h["units"]) * nav
    return total


def mf_value(holdings: Iterable[Row], market: MarketData) -> Decimal:
    return _units_value(holdings, market.navs)


def mf_invested(holdings: Iterable[Row], market: MarketData) -> Decimal:
    """Cost of the open holdings that have a NAV."""
    return sum(
        (
            dec(h["invested"])
            for h in holdings
            if dec(h["units"]) > 0 and (h.get("scheme_code") or "").strip() in market.navs
        ),
        ZERO,
    )


def nps_value(holdings: Iterable[Row], market: MarketData) -> Decimal:
    """Units x NAV over NPS schemes with a NAV."""
    return _units_value(holdings, market.nps_navs)


def stocks_value_inr(holdings: Iterable[Row], market: MarketData) -> Decimal:
    total = ZERO
    for h in holdings:
        price = market.prices.get((h["market"], h["symbol"]))
        if price is None:
            continue
        value = dec(h["quantity"]) * price
        if h["currency"] == "USD":
            if market.usd_inr is None:
                continue
            value *= market.usd_inr
        total += value
    return total


def funding_rate(credits: Iterable[Row]) -> Decimal | None:
    """INR per USD of one portfolio's wallet credits, weighted by the USD credited."""
    rated = [
        (dec(c["amount"]), dec(c["exchange_rate"]))
        for c in credits
        if c["exchange_rate"] is not None and dec(c["amount"]) > 0
    ]
    usd = sum((amount for amount, _ in rated), ZERO)
    return sum((amount * rate for amount, rate in rated), ZERO) / usd if usd else None


def stocks_invested_inr(
    holdings: Iterable[Row], market: MarketData, usd_cost_rate: Decimal | None = None
) -> Decimal:
    """Cost of the holdings `stocks_value_inr` values; USD at the funding rate, else the latest."""
    total = ZERO
    for h in holdings:
        if (h["market"], h["symbol"]) not in market.prices:
            continue
        cost = dec(h["invested"])
        if h["currency"] == "USD":
            if market.usd_inr is None:
                continue
            cost *= usd_cost_rate or market.usd_inr
        total += cost
    return total


def espp_invested(lots: Iterable[Row], pending: Iterable[Row]) -> Decimal | None:
    """Cost of the valued shares still held, plus purchases not delivered yet."""
    valued = [lot for lot in lots if lot["value_inr"] is not None]
    if any(lot["held_basis_inr"] is None for lot in valued):
        return None
    return sum((dec(lot["held_basis_inr"]) for lot in valued), ZERO) + sum(
        (dec(row["cost_inr"]) for row in pending), ZERO
    )


def card_dues(bills: Iterable[Row]) -> Decimal:
    return sum(
        (max(dec(b["amount"]) - dec(b["paid_amount"]), ZERO) for b in bills if b["amount"] is not None),
        ZERO,
    )


def pf_balance(entries: Iterable[Row]) -> Decimal:
    """Employee + employer amounts of every PF row (contributions and interest); EPS excluded."""
    return sum((dec(e["employee_amount"]) + dec(e["employer_amount"]) for e in entries), ZERO)


def ppf_balance(entries: Iterable[Row]) -> Decimal:
    """Investments + interest over every PPF row."""
    return sum((dec(e["amount"]) for e in entries), ZERO)


# Compounding periods per year (web/src/app/core/calc/fd.ts); 0 pays interest out.
COMPOUNDING_PER_YEAR = {"monthly": 12, "quarterly": 4, "half_yearly": 2, "yearly": 1, "payout": 0}


def _days(start: Any, end: Any) -> int:
    return (date.fromisoformat(str(end)) - date.fromisoformat(str(start))).days


def fd_amount(fd: Row, today: str) -> Decimal:
    """Principal x (1 + rate/100/n) ^ (n x days/365), days counted to today or maturity."""
    principal = dec(fd["principal"])
    n = COMPOUNDING_PER_YEAR.get(str(fd["compounding"]), 4)
    if n == 0:
        return principal
    term = _days(fd["start_date"], fd["maturity_date"])
    days = min(max(_days(fd["start_date"], today), 0), term)
    if days == 0:
        return principal
    return principal * (1 + dec(fd["rate"]) / 100 / n) ** (Decimal(n * days) / 365)


def fd_value(fds: Iterable[Row], today: str) -> Decimal:
    return sum((fd_amount(fd, today) for fd in fds), ZERO)


def snapshot_values(
    data: Mapping[str, Iterable[Row]], market: MarketData, portfolio_id: str, today: str
) -> SnapshotValues:
    """
    Totals for one portfolio on `today` (`YYYY-MM-DD`). `data` holds the owner tables:
    mf_holdings, stock_holdings, equity_lots, savings_accounts, card_bills (each bill carrying
    its card's portfolio_id), pf_entries, ppf_entries, nps_holdings and fixed_deposits.
    """
    stocks = _in(data["stock_holdings"], portfolio_id)
    india = [h for h in stocks if h["market"] == "IN"]
    us = [h for h in stocks if h["market"] == "US"]
    return SnapshotValues(
        mf_value=mf_value(_in(data["mf_holdings"], portfolio_id), market),
        foreign_wallet_value=sum(
            (dec(row["balance"]) for row in _in(data.get("foreign_wallets", ()), portfolio_id)),
            ZERO,
        ) * (market.usd_inr or ZERO),
        india_stocks_value=stocks_value_inr(india, market),
        us_stocks_value=stocks_value_inr(us, market),
        rsu_esop_value=sum(
            (dec(lot["value_inr"]) for lot in _in(data["equity_lots"], portfolio_id)), ZERO
        ),
        espp_value=sum(
            (dec(lot["value_inr"]) for lot in _in(data.get("espp_lots", ()), portfolio_id)),
            ZERO,
        ),
        espp_wallet_value=sum(
            (dec(row["value_inr"]) for row in _in(data.get("espp_wallets", ()), portfolio_id)
             if row["value_inr"] is not None),
            ZERO,
        ),
        espp_pending_value=sum(
            (dec(row["cost_inr"]) for row in _in(data.get("espp_pending", ()), portfolio_id)
             if row["cost_inr"] is not None),
            ZERO,
        ),
        savings=sum((dec(a["balance"]) for a in _in(data["savings_accounts"], portfolio_id)), ZERO),
        card_dues=card_dues(_in(data["card_bills"], portfolio_id)),
        pf_balance=pf_balance(_in(data["pf_entries"], portfolio_id)),
        ppf_balance=ppf_balance(_in(data["ppf_entries"], portfolio_id)),
        nps_value=nps_value(_in(data["nps_holdings"], portfolio_id), market),
        fd_value=fd_value(_in(data["fixed_deposits"], portfolio_id), today),
        mf_invested=mf_invested(_in(data["mf_holdings"], portfolio_id), market),
        india_stocks_invested=stocks_invested_inr(india, market),
        us_stocks_invested=stocks_invested_inr(
            us, market, funding_rate(_in(data.get("foreign_credits", ()), portfolio_id))
        ),
        espp_invested=espp_invested(
            _in(data.get("espp_lots", ()), portfolio_id),
            _in(data.get("espp_pending", ()), portfolio_id),
        ),
    )
