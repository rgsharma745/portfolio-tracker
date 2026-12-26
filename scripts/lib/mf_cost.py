"""Cost of the mutual fund units held on past dates, replayed from `mf_transactions`.

Follows the app's realized P&L rules (web/src/app/core/calc/mf-realized.ts): FIFO per
portfolio, folio and scheme, running balances for same-day order, and reversed purchases
left out. A cost that the ledger cannot prove is None, never a guess.
"""

from __future__ import annotations

from bisect import bisect_right
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

ZERO = Decimal(0)
PURCHASES = frozenset({"PURCHASE", "PURCHASE_SIP", "SWITCH_IN", "DIVIDEND_REINVEST"})
DISPOSALS = frozenset({"REDEMPTION", "SWITCH_OUT"})
REVERSIBLE = frozenset({"PURCHASE", "PURCHASE_SIP"})
NON_UNIT_TYPES = frozenset({"DIVIDEND_PAYOUT", "STT_TAX", "STAMP_DUTY_TAX", "TDS_TAX", "MISC"})

PositionKey = tuple[str, str, str]


@dataclass
class Lot:
    units: Decimal
    cost: Decimal | None


@dataclass(frozen=True)
class Entry:
    type: str
    amount: Decimal | None
    units: Decimal | None
    nav: Decimal | None
    balance: Decimal | None
    stamp_duty: Decimal

    @property
    def cost(self) -> Decimal | None:
        """What a purchase cost, with its stamp duty. None if the amount is missing or zero."""
        return abs(self.amount) + self.stamp_duty if self.amount else None

    @property
    def before(self) -> Decimal | None:
        if self.units is None or self.balance is None:
            return None
        return self.balance - self.units


@dataclass(frozen=True)
class PositionHistory:
    """Cost after each day with activity, and the units left at the end (None if unknown)."""

    days: list[str]
    costs: list[Decimal | None]
    closing_units: Decimal | None

    def cost_on(self, day: str) -> Decimal | None:
        index = bisect_right(self.days, day)
        return self.costs[index - 1] if index else ZERO


def position_key(row: dict[str, Any]) -> PositionKey:
    scheme = row.get("scheme_code") or " ".join(row["scheme_name"].lower().split())
    return str(row["portfolio_id"]), row.get("folio") or "", scheme


def _entry(row: dict[str, Any]) -> Entry:
    amount, units, nav, balance = (
        None if row[key] is None else Decimal(str(row[key]))
        for key in ("amount", "units", "nav", "balance")
    )
    stamp_duty = Decimal(str(row.get("stamp_duty") or 0))
    return Entry(row["transaction_type"], amount, units, nav, balance, stamp_duty)


def _without_reversed(entries: list[Entry]) -> list[Entry]:
    """Drop one purchase per matching reversal on the same day.

    The app flags a day with several matching purchases as ambiguous. Here they share the same
    amount, units, NAV and balance, so whichever is dropped leaves the same cost.
    """
    groups: dict[tuple[Decimal, ...], tuple[list[Entry], list[Entry]]] = defaultdict(lambda: ([], []))
    for entry in entries:
        before = entry.before
        if not entry.amount or not entry.units or entry.nav is None or before is None:
            continue
        reversal = entry.type == "REVERSAL" and entry.units < 0
        if not reversal and not (entry.type in REVERSIBLE and entry.units > 0):
            continue
        peak = before if reversal else entry.balance
        assert peak is not None  # `before` is known only when the balance is
        groups[(abs(entry.amount), abs(entry.units), entry.nav, peak)][reversal].append(entry)
    cancelled = {
        id(entry)
        for bought, reversed_ in groups.values()
        for pair in zip(bought, reversed_)
        for entry in pair
    }
    return [entry for entry in entries if id(entry) not in cancelled]


def _order_day(entries: list[Entry], last_balance: Decimal | None) -> list[Entry] | None:
    """One day's rows in the order their running balances prove, else None."""
    if len(entries) < 2:
        return entries
    if any(entry.before is None for entry in entries):
        return None
    closing = {entry.balance for entry in entries}
    starts = [entry for entry in entries if entry.before not in closing]
    before: Decimal | None = None
    if last_balance is not None and any(entry.before == last_balance for entry in entries):
        before = last_balance
    elif len(starts) == 1:
        before = starts[0].before
    remaining, ordered = list(entries), []
    while remaining:
        candidates = [entry for entry in remaining if entry.before == before]
        if len(candidates) != 1:
            return None
        ordered.append(candidates[0])
        remaining.remove(candidates[0])
        before = candidates[0].balance
    return ordered


def _sell(lots: list[Lot], units: Decimal) -> None:
    while units > 0 and lots:
        lot = lots[0]
        if lot.units <= units:
            units -= lot.units
            lots.pop(0)
            continue
        if lot.cost is not None:
            lot.cost -= lot.cost * units / lot.units
        lot.units -= units
        units = ZERO
    if units > 0:
        raise ValueError("sold more units than the ledger holds")


def _move_units(lots: list[Lot], entry: Entry) -> list[Lot]:
    """The lots after one row. Raises ValueError if it sells more than they hold."""
    units = entry.units
    if units is not None and units > 0:
        return [*lots, Lot(units, entry.cost if entry.type in PURCHASES else None)]
    if units is not None and units < 0 and entry.type in DISPOSALS:
        _sell(lots, -units)
        return lots
    return [Lot(entry.balance, None)] if entry.balance else []


def _balance_after(entry: Entry, last_balance: Decimal | None) -> Decimal | None:
    if entry.balance is not None:
        return entry.balance
    # Without a balance of its own, the row continues from the last one.
    if entry.units is None or last_balance is None:
        return None
    return last_balance + entry.units


def _apply(lots: list[Lot], entry: Entry, last_balance: Decimal | None) -> tuple[list[Lot], Decimal | None]:
    before = entry.before
    if before is not None and before != last_balance:
        # A gap in the ledger: the units before this row are real, but their cost is unknown.
        lots = [Lot(before, None)] if before > 0 else []
    try:
        lots = _move_units(lots, entry)
    except ValueError:
        return [Lot(ZERO, None)], None
    balance = _balance_after(entry, last_balance)
    if balance is None:
        return [Lot(ZERO, None)], None
    return (lots if balance > 0 else []), balance


def _cost(lots: list[Lot]) -> Decimal | None:
    total = ZERO
    for lot in lots:
        if lot.cost is None:
            return None
        total += lot.cost
    return total


def replay(rows: Iterable[dict[str, Any]]) -> PositionHistory:
    """The cost history of one position, from all of its transactions."""
    by_day: dict[str, list[Entry]] = defaultdict(list)
    for row in rows:
        entry = _entry(row)
        if entry.units == 0 or (entry.units is None and entry.type in NON_UNIT_TYPES):
            continue
        by_day[row["transaction_date"]].append(entry)

    days, costs = sorted(by_day), []
    lots: list[Lot] = []
    balance: Decimal | None = ZERO
    for day in days:
        ordered = _order_day(_without_reversed(by_day[day]), balance)
        if ordered is None:
            lots, balance = [Lot(ZERO, None)], None
        else:
            for entry in ordered:
                lots, balance = _apply(lots, entry, balance)
        costs.append(_cost(lots))
    return PositionHistory(days, costs, balance)


def replay_all(rows: Iterable[dict[str, Any]]) -> dict[PositionKey, PositionHistory]:
    positions: dict[PositionKey, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        positions[position_key(row)].append(row)
    return {key: replay(position) for key, position in positions.items()}
