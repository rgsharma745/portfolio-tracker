"""Fill the mutual fund invested amount on past snapshots from the imported transactions.

    python -m tools.backfill_mf_invested                 # preview, production (.env.prod)
    python -m tools.backfill_mf_invested --apply         # asks to type BACKFILL, then writes
    python -m tools.backfill_mf_invested --local         # the local stack (.env.local)

Only `mf_invested` is written, and only where it is empty: amounts recorded by the snapshot
job are never replaced, so re-running is safe. A day is left empty when the transactions
cannot prove its cost. Prints counts and dates, never amounts.
"""

from __future__ import annotations

import argparse
import os
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from requests import RequestException

from lib.jobs import JobError, fetch_all
from lib.mf_cost import ZERO, PositionHistory, PositionKey, position_key, replay_all
from lib.supabase_rest import SupabaseRest
from tools import run_local, run_prod
from tools.run_prod import SetupError

PAISE = Decimal("0.01")
UNIT_TOLERANCE = Decimal("0.001")
MISMATCH = "current holdings do not match the imported transactions"
UNPROVEN = "the transactions do not prove the cost"
NOT_SAME_HOLDINGS = "the snapshot has a value without a cost, or a cost without a value"


@dataclass
class Plan:
    """What to write for one portfolio, and why other days stay empty."""

    updates: list[tuple[str, str, Decimal]] = field(default_factory=list)
    skipped: Counter[str] = field(default_factory=Counter)
    mismatched_funds: int = 0


def _mismatched(
    holdings: list[dict[str, Any]], histories: dict[PositionKey, PositionHistory]
) -> Counter[str]:
    """Funds per portfolio whose units today differ between the holdings and the ledger."""
    held: dict[PositionKey, Decimal] = defaultdict(lambda: ZERO)
    for row in holdings:
        held[position_key(row)] += Decimal(str(row["units"]))
    result: Counter[str] = Counter()
    for key in held.keys() | histories.keys():
        history = histories.get(key)
        units = history.closing_units if history else ZERO
        # Unknown closing units already leave that position's cost unproven.
        if units is not None and abs(units - held.get(key, ZERO)) > UNIT_TOLERANCE:
            result[key[0]] += 1
    return result


def build_plans(
    snapshots: list[dict[str, Any]],
    transactions: list[dict[str, Any]],
    holdings: list[dict[str, Any]],
) -> dict[str, Plan]:
    histories = replay_all(transactions)
    by_portfolio: dict[str, list[PositionHistory]] = defaultdict(list)
    for key, history in histories.items():
        by_portfolio[key[0]].append(history)
    mismatched = _mismatched(holdings, histories)

    plans: dict[str, Plan] = defaultdict(Plan)
    for row in sorted(snapshots, key=lambda s: s["snap_date"]):
        portfolio_id = str(row["portfolio_id"])
        plan = plans[portfolio_id]
        plan.mismatched_funds = mismatched[portfolio_id]
        if plan.mismatched_funds:
            plan.skipped[MISMATCH] += 1
            continue
        costs = [history.cost_on(row["snap_date"]) for history in by_portfolio[portfolio_id]]
        known = [cost for cost in costs if cost is not None]
        if len(known) != len(costs):
            plan.skipped[UNPROVEN] += 1
            continue
        invested = sum(known, ZERO).quantize(PAISE, ROUND_HALF_UP)
        if (invested > 0) != (Decimal(str(row["mf_value"])) > 0):
            plan.skipped[NOT_SAME_HOLDINGS] += 1
            continue
        plan.updates.append((str(row["id"]), row["snap_date"], invested))
    return dict(plans)


def load(db: SupabaseRest) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    snapshots = fetch_all(
        db, "portfolio_snapshots", "id,portfolio_id,snap_date,mf_value::text",
        page_by="id", mf_invested="is.null",
    )
    transactions = fetch_all(
        db, "mf_transactions",
        "portfolio_id,folio,scheme_code,scheme_name,transaction_date,transaction_type,"
        "amount::text,units::text,nav::text,balance::text,stamp_duty::text",
        page_by="id",
    )
    holdings = fetch_all(
        db, "mf_holdings", "portfolio_id,folio,scheme_code,scheme_name,units::text", page_by="id"
    )
    return snapshots, transactions, holdings


def write(db: SupabaseRest, plans: dict[str, Plan]) -> int:
    written = 0
    for plan in plans.values():
        for snapshot_id, _, invested in plan.updates:
            response = db.update(
                "portfolio_snapshots", {"mf_invested": str(invested)},
                id=f"eq.{snapshot_id}", mf_invested="is.null", select="id",
            )
            if response.status_code != 200:
                raise JobError(
                    f"Could not update a snapshot (HTTP {response.status_code}) after {written}; "
                    "re-running is safe"
                )
            written += len(response.json())
    return written


def print_plans(plans: dict[str, Plan], names: dict[str, str]) -> None:
    for portfolio_id, plan in sorted(plans.items(), key=lambda item: names.get(item[0], "")):
        days = [day for _, day, _ in plan.updates]
        period = f" ({days[0]} to {days[-1]})" if days else ""
        print(f"  {names.get(portfolio_id, 'portfolio')}: {len(days)} days to fill{period}")
        for reason, count in plan.skipped.items():
            funds = f" ({plan.mismatched_funds} funds)" if reason == MISMATCH else ""
            print(f"    {count} days left empty: {reason}{funds}")


def _count(number: int, noun: str) -> str:
    return f"{number} {noun}{'' if number == 1 else 's'}"


def summary(plans: dict[str, Plan]) -> str:
    """Each portfolio has its own snapshot per day, so days and snapshots are counted apart."""
    filled = [plan for plan in plans.values() if plan.updates]
    days = {day for plan in filled for _, day, _ in plan.updates}
    snapshots = sum(len(plan.updates) for plan in filled)
    return (
        f"{_count(len(days), 'day')} across {_count(len(filled), 'portfolio')} "
        f"({_count(snapshots, 'snapshot')} in total)"
    )


def _database(local: bool) -> tuple[SupabaseRest, str]:
    if local:
        settings = run_local._load_local_settings()
        host = run_local.prepare("snapshot", settings)
    else:
        settings = run_prod.load_settings(dict(os.environ))
        host = run_prod.prepare("snapshot", settings)
    return SupabaseRest(settings["SUPABASE_URL"], settings["SUPABASE_SERVICE_ROLE_KEY"]), host


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m tools.backfill_mf_invested", description=(__doc__ or "").split("\n")[0]
    )
    parser.add_argument("--apply", action="store_true", help="write after the preview and a confirmation")
    parser.add_argument("--local", action="store_true", help="use the local stack instead of production")
    args = parser.parse_args(argv)
    try:
        db, host = _database(args.local)
        print(f"Supabase target: {host} ({'local' if args.local else 'production'})")
        plans = build_plans(*load(db))
        names = {str(p["id"]): str(p["name"]) for p in fetch_all(db, "portfolios", "id,name")}
        print_plans(plans, names)
        if not any(plan.updates for plan in plans.values()):
            print("Nothing to fill.")
            return 0
        if not args.apply:
            print("Preview only. Nothing written. Re-run with --apply to fill these days.")
            return 0
        if not sys.stdin.isatty() or input(f"Type BACKFILL to fill {summary(plans)}: ").strip() != "BACKFILL":
            print("Cancelled. Nothing written.")
            return 1
        print(f"Filled {_count(write(db, plans), 'snapshot')}.")
        return 0
    except RequestException:
        print("backfill_mf_invested: Supabase request failed; check connectivity and retry", file=sys.stderr)
        return 1
    except (JobError, SetupError) as error:
        print(f"backfill_mf_invested: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
