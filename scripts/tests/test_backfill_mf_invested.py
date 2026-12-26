"""Rebuilding the cost of mutual funds on past snapshot dates (fictional funds only)."""

from __future__ import annotations

from decimal import Decimal
from typing import Any

import pytest

from lib.mf_cost import replay
from lib.supabase_rest import SupabaseRest
from tools import backfill_mf_invested as backfill
from tests.conftest import AuthUser


def txn(day: str, kind: str, units: str, amount: str | None, balance: str | None, **extra: Any) -> dict[str, Any]:
    return {
        "portfolio_id": "p1", "folio": "F1", "scheme_code": "111", "scheme_name": "Sample Fund",
        "transaction_date": day, "transaction_type": kind, "units": units, "amount": amount,
        "nav": "10", "balance": balance, **extra,
    }


def holding(units: str, **extra: Any) -> dict[str, Any]:
    return {"portfolio_id": "p1", "folio": "F1", "scheme_code": "111", "scheme_name": "Sample Fund",
            "units": units, **extra}


def snap(day: str, value: str = "100", portfolio: str = "p1") -> dict[str, Any]:
    return {"id": f"{portfolio}-{day}", "portfolio_id": portfolio, "snap_date": day, "mf_value": value}


def test_cost_follows_purchases_and_first_in_first_out_sales() -> None:
    history = replay([
        txn("2026-03-01", "REDEMPTION", "-15", "-400", "5"),
        txn("2026-01-01", "PURCHASE", "10", "100", "10"),
        txn("2026-02-01", "PURCHASE_SIP", "10", "200", "20"),
        txn("2026-04-01", "SWITCH_OUT", "-5", "-150", "0"),
    ])
    expected = {"2025-12-31": 0, "2026-01-01": 100, "2026-01-31": 100, "2026-02-01": 300,
                "2026-03-15": 100, "2026-04-01": 0}
    assert {day: history.cost_on(day) for day in expected} == expected
    assert history.closing_units == 0


def test_cost_includes_stamp_duty() -> None:
    history = replay([
        txn("2026-01-01", "PURCHASE", "10", "1999.90", "10", stamp_duty="0.10"),
        txn("2026-02-01", "REDEMPTION", "-5", "-1500", "5"),
    ])
    assert (history.cost_on("2026-01-31"), history.cost_on("2026-02-01")) == (2000, 1000)


def test_same_day_rows_follow_their_running_balances() -> None:
    history = replay([
        txn("2026-01-02", "REDEMPTION", "-10", "-150", "5"),
        txn("2026-01-02", "PURCHASE", "5", "75", "15"),
        txn("2026-01-01", "PURCHASE", "10", "100", "10"),
    ])
    assert history.cost_on("2026-01-02") == 75


@pytest.mark.parametrize("bought", [1, 2])
def test_a_reversed_purchase_costs_nothing(bought: int) -> None:
    rows = [txn("2026-01-01", "PURCHASE", "10", "100", "10") for _ in range(bought)]
    history = replay([*rows, txn("2026-01-01", "REVERSAL", "-10", "-100", "0")])
    assert history.cost_on("2026-01-01") == 100 * (bought - 1)


def test_unproven_cost_is_unknown_until_the_position_closes() -> None:
    history = replay([
        txn("2026-01-01", "PURCHASE", "10", "100", "30"),  # 20 units predate the ledger
        txn("2026-02-01", "REDEMPTION", "-30", "-300", "0"),
        txn("2026-03-01", "PURCHASE", "10", "120", "10"),
        txn("2026-04-01", "SWITCH_IN_MERGER", "5", "60", "15"),
    ])
    assert history.cost_on("2026-01-01") is None
    assert history.cost_on("2026-02-01") == 0
    assert history.cost_on("2026-03-01") == 120
    assert history.cost_on("2026-04-01") is None


def test_plan_fills_provable_days_and_explains_the_rest() -> None:
    transactions = [
        txn("2026-01-02", "PURCHASE", "10", "100.005", "10"),
        txn("2026-01-02", "PURCHASE", "10", "100", "10", portfolio_id="p2"),
    ]
    plans = backfill.build_plans(
        [snap("2026-01-03"), snap("2026-01-01", "0"), snap("2026-01-02", "0"),
         snap("2026-01-03", portfolio="p2"), snap("2026-01-03", "0", "p3")],
        transactions,
        [holding("10"), holding("12", portfolio_id="p2")],
    )
    assert plans["p1"].updates == [
        ("p1-2026-01-01", "2026-01-01", Decimal("0.00")),
        ("p1-2026-01-03", "2026-01-03", Decimal("100.01")),
    ]
    assert plans["p1"].skipped == {backfill.NOT_SAME_HOLDINGS: 1}
    assert plans["p2"].updates == []
    assert plans["p2"].skipped == {backfill.MISMATCH: 1}
    # A portfolio that never held a fund has a true zero, so the combined chart is not broken.
    assert plans["p3"].updates == [("p3-2026-01-03", "2026-01-03", Decimal("0.00"))]


def test_a_fund_added_by_hand_leaves_its_portfolio_empty() -> None:
    plans = backfill.build_plans(
        [snap("2026-01-03")], [txn("2026-01-02", "PURCHASE", "10", "100", "10")],
        [holding("10"), holding("5", scheme_code="222", folio=None)],
    )
    assert plans["p1"].mismatched_funds == 1
    assert not plans["p1"].updates


@pytest.mark.parametrize(("args", "tty", "answer", "code", "writes"), [
    ([], True, "BACKFILL", 0, 0),
    (["--apply"], True, "yes", 1, 0),
    (["--apply"], False, "BACKFILL", 1, 0),
    (["--apply"], True, "BACKFILL", 0, 1),
])
def test_writes_only_after_apply_and_confirmation(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str],
    args: list[str], tty: bool, answer: str, code: int, writes: int,
) -> None:
    calls: list[Any] = []
    rows = ([snap("2026-01-03")], [txn("2026-01-02", "PURCHASE", "10", "98765", "10")], [holding("10")])
    monkeypatch.setattr(backfill, "_database", lambda _local: (object(), "example.test"))
    monkeypatch.setattr(backfill, "load", lambda _db: rows)
    monkeypatch.setattr(backfill, "fetch_all", lambda *_args: [{"id": "p1", "name": "Me"}])
    monkeypatch.setattr(backfill, "write", lambda _db, plans: calls.append(plans) or 1)
    monkeypatch.setattr("sys.stdin.isatty", lambda: tty)
    monkeypatch.setattr("builtins.input", lambda _prompt: answer)
    assert backfill.main(args) == code
    assert len(calls) == writes
    assert "98765" not in capsys.readouterr().out


def test_summary_counts_a_day_once_for_several_portfolios() -> None:
    one = Decimal("1")
    plans = {
        "p1": backfill.Plan(updates=[("a", "2026-01-01", one), ("b", "2026-01-02", one)]),
        "p2": backfill.Plan(updates=[("c", "2026-01-02", one)]),
        "p3": backfill.Plan(),
    }
    assert backfill.summary(plans) == "2 days across 2 portfolios (3 snapshots in total)"
    assert backfill.summary({"p2": plans["p2"]}) == "1 day across 1 portfolio (1 snapshot in total)"


def test_write_fills_empty_days_and_keeps_recorded_ones(service: SupabaseRest, user_a: AuthUser) -> None:
    portfolio = service.insert("portfolios", {"owner_id": user_a.id, "name": "pytest-backfill"}).json()[0]["id"]
    try:
        base = {"owner_id": user_a.id, "portfolio_id": portfolio, "mf_value": "150"}
        empty = service.insert("portfolio_snapshots", {**base, "snap_date": "2026-01-03"}).json()[0]["id"]
        recorded = service.insert(
            "portfolio_snapshots", {**base, "snap_date": "2026-01-04", "mf_invested": "90"}
        ).json()[0]["id"]
        plan = backfill.Plan(updates=[(empty, "2026-01-03", Decimal("100.01")), (recorded, "2026-01-04", Decimal("1"))])
        assert backfill.write(service, {portfolio: plan}) == 1
        assert backfill.write(service, {portfolio: plan}) == 0
        rows = service.select("portfolio_snapshots", portfolio_id=f"eq.{portfolio}", order="snap_date").json()
        assert [(row["mf_invested"], row["mf_value"]) for row in rows] == [(100.01, 150), (90, 150)]
    finally:
        # user_a is shared by the whole session; its snapshots go with the portfolio.
        service.delete("portfolios", id=f"eq.{portfolio}")
