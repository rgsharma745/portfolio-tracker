from collections.abc import Iterator
from decimal import Decimal
from typing import Any

import pytest

from jobs.backup import export
from lib.supabase_rest import SupabaseRest

from .conftest import AuthUser, _make_user


@pytest.fixture
def foreign_owner(service: SupabaseRest, anon: SupabaseRest) -> Iterator[AuthUser]:
    yield from _make_user(service, anon)


def test_foreign_equity_ledger(
    anon: SupabaseRest, service: SupabaseRest, foreign_owner: AuthUser, user_b: AuthUser,
) -> None:
    token = foreign_owner.token
    portfolio = anon.insert("portfolios", {"name": "pytest-Foreign"}, token=token).json()[0]["id"]
    scope = {"portfolio_id": f"eq.{portfolio}"}

    def rows(table: str, as_user: str = token) -> list[dict[str, Any]]:
        response = anon.select(table, token=as_user, **scope)
        response.raise_for_status()
        return response.json()

    def write(ledger: str, entries: list[dict[str, Any]], **options: Any):
        return anon.rpc("write_foreign_ledger", {
            "target_portfolio": portfolio, "ledger": ledger, "entries": entries, **options,
        }, token=token)

    def reviewed(ledger: str, entries: list[dict[str, Any]], operation: str = "import", **options: Any):
        preview = write(ledger, entries, operation=operation, preview=True, **options)
        assert preview.ok, preview.text
        result = write(ledger, entries, operation=operation, expected=preview.json(), **options)
        assert result.ok, result.text
        return result.json()

    legacy = {"portfolio_id": portfolio, "symbol": "OLDUS", "market": "US", "currency": "USD"}
    assert anon.insert("stock_holdings", legacy, token=token).ok
    start = write("wallet", [], operation="start", preview=True)
    assert start.ok
    assert start.json()["retired"] == 1
    assert rows("v_stock_positions")[0]["symbol"] == "OLDUS"
    assert reviewed("wallet", [], "start")["retired"] == 1
    assert rows("v_stock_positions") == []

    deposit = {"entry_date": "2026-11-30", "side": "deposit", "inr_amount": "999",
               "gst": "1", "exchange_rate": "91.2345", "amount": "11"}
    buy = {"entry_date": "2026-12-01", "side": "buy", "symbol": "SAMPLE",
           "quantity": "0.500000000000000001", "price": "10", "amount": "5", "commission": "0.05"}
    sell = {**buy, "side": "sell", "price": "12", "amount": "6", "commission": "0.01"}
    assert not write("trades", [sell, buy], operation="import", preview=True).ok
    assert rows("foreign_trades") == []
    preview = write("trades", [buy, buy], operation="import", preview=True)
    assert preview.ok
    assert preview.json()["positions"] == {"SAMPLE": "1.000000000000000002"}
    assert rows("foreign_holdings") == []
    assert reviewed("trades", [buy, buy])["added"] == 2
    holding_id = rows("foreign_holdings")[0]["id"]
    trade_id = rows("foreign_trades")[0]["id"]
    assert write("trades", [{**buy, "amount": "6"}], operation="edit", entry_id=trade_id).ok
    assert rows("foreign_holdings")[0]["invested"] == 11.1
    assert write("trades", [buy], operation="edit", entry_id=trade_id).ok
    assert rows("foreign_holdings")[0]["id"] == holding_id
    assert reviewed("trades", [buy, buy])["skipped"] == [1, 2]
    assert reviewed("trades", [buy], include_duplicates=[1])["added"] == 1
    assert reviewed("wallet", [deposit])["balance"] == "-4.15"
    assert reviewed("trades", [sell])["balance"] == "1.84"
    holding = rows("foreign_holdings")[0]
    assert holding["invested"] == 10.1
    assert holding["buy_commission"] == 0.1
    assert holding["id"] == holding_id
    assert rows("v_stock_positions")[0]["id"] == holding_id
    assert rows("v_stock_positions")[0]["buy_commission"] == 0.1
    assert rows("v_stock_positions", user_b.token) == []
    assert rows("foreign_holdings", user_b.token) == []
    assert not anon.rpc("reconcile_foreign_holdings", {"target_portfolio": portfolio}, token=token).ok
    assert reviewed("wallet", [{**deposit, "side": "withdrawal", "amount": "0.84"}])["balance"] == "1.00"
    assert reviewed("trades", [sell])["skipped"] == [1]
    assert reviewed("trades", [sell, sell, sell])["positions"] == {}
    assert rows("v_stock_positions") == []
    assert rows("foreign_holdings") == []
    assert rows("v_foreign_wallet_balances", user_b.token) == []
    assert rows("foreign_trades", user_b.token) == []

    args = {"target_portfolio": portfolio, "ledger": "wallet", "entries": [deposit],
            "operation": "add"}
    assert anon.rpc("write_foreign_ledger", args, token=user_b.token).status_code == 403
    assert not anon.rpc("write_foreign_ledger", args).ok
    assert not anon.insert("foreign_trades", {**buy, "portfolio_id": portfolio}, token=token).ok
    original = next(row for row in rows("foreign_trades") if row["side"] == "buy")
    assert not write("trades", [], operation="delete", entry_id=original["id"]).ok

    archived = export(service)["tables"]["foreign_trades"]
    exported_buy = next(row for row in archived if row["id"] == original["id"])
    assert Decimal(exported_buy["quantity"]) == Decimal(buy["quantity"])


def test_manual_overrides_reconcile_with_trades_and_historical_opening_adjustments(
    anon: SupabaseRest, service: SupabaseRest, foreign_owner: AuthUser, user_b: AuthUser,
) -> None:
    token = foreign_owner.token
    portfolio = anon.insert("portfolios", {"name": "pytest-Adjustments"}, token=token).json()[0]["id"]

    def trade(side: str, day: str, qty: str, amount: str, commission: str = "0"):
        return anon.rpc("write_foreign_ledger", {
            "target_portfolio": portfolio, "ledger": "trades", "operation": "add",
            "entries": [{"entry_date": day, "symbol": "SAMPLE", "side": side,
                         "quantity": qty, "amount": amount, "price": "10", "commission": commission}],
        }, token=token)

    def adjustment(values: dict[str, str] | None, id_: str | None = None, as_user: str = token):
        return anon.rpc("write_foreign_holding_adjustment", {
            "target_portfolio": portfolio, "ticker": "SAMPLE", "adjustment": values,
            "adjustment_id": id_, "remove_adjustment": values is None,
        }, token=as_user)

    def rows(relation: str):
        resp = anon.select(relation, token=token, portfolio_id=f"eq.{portfolio}")
        assert resp.ok, resp.text
        return resp.json()

    assert trade("buy", "2026-01-01", "2", "100", "3").ok
    split = {"kind": "split", "effective_on": "2026-01-03", "shares_before": "2", "shares_after": "3"}
    assert adjustment(split, as_user=user_b.token).status_code == 403
    assert not adjustment(split).ok
    assert rows("foreign_holdings")[0]["quantity"] == 2
    opening = service.insert("foreign_holding_adjustments", {
        "owner_id": foreign_owner.id, "portfolio_id": portfolio, "symbol": "SAMPLE",
        "kind": "opening", "effective_on": "2026-01-03", "quantity": "3",
    })
    assert opening.ok, opening.text
    assert service.rpc("reconcile_foreign_holdings", {"target_portfolio": portfolio}).ok
    assert rows("foreign_holdings")[0]["quantity"] == 3
    assert rows("foreign_holdings")[0]["invested"] == 103
    assert rows("foreign_holdings")[0]["buy_commission"] == 3
    assert rows("v_foreign_wallet_balances")[0]["balance"] == -103

    assert not trade("sell", "2026-01-02", "3", "30").ok
    assert trade("sell", "2026-01-03", "2.5", "25").ok
    assert not adjustment(None, opening.json()[0]["id"]).ok
    assert adjustment({"effective_on": "2026-01-03", "quantity": "4"}, opening.json()[0]["id"]).ok
    assert rows("foreign_holding_adjustments")[0]["kind"] == "opening"
    assert rows("foreign_holdings")[0]["quantity"] == 1.5
    assert trade("buy", "2026-01-04", "0.5", "5", "1").ok
    assert rows("foreign_holdings")[0]["quantity"] == 2

    override = {"effective_on": "2026-01-04", "quantity": "4"}
    assert adjustment(override).ok
    override_id = next(r["id"] for r in rows("foreign_holding_adjustments") if r["kind"] == "override")
    assert rows("foreign_holdings")[0]["quantity"] == 4
    assert rows("foreign_holdings")[0]["buy_commission"] == 2.125
    assert rows("v_foreign_wallet_balances")[0]["balance"] == -84
    assert trade("sell", "2026-01-05", "3", "30").ok
    assert rows("foreign_holdings")[0]["quantity"] == 1
    assert rows("foreign_holdings")[0]["invested"] == 6
    assert rows("foreign_holdings")[0]["buy_commission"] == 1

    assert not adjustment(None, override_id).ok
    assert rows("foreign_holdings")[0]["quantity"] == 1
    assert adjustment({**override, "quantity": "5"}, override_id).ok
    assert rows("foreign_holdings")[0]["quantity"] == 2
    assert rows("foreign_holdings")[0]["invested"] == 13.725

    assert rows("v_foreign_wallet_balances")[0]["balance"] == -54
    assert trade("buy", "2026-01-06", "2", "60", "2").ok
    quantity_only = {"kind": "override", "effective_on": "2026-01-06", "quantity": "8"}
    assert not adjustment({**quantity_only, "effective_on": "2025-12-31"}).ok
    assert adjustment(quantity_only).ok
    holding = rows("foreign_holdings")[0]
    assert holding["quantity"] == 8
    assert holding["invested"] == 75.725
    assert holding["buy_commission"] == 3.225
    assert trade("sell", "2026-01-07", "4", "65").ok
    holding = rows("foreign_holdings")[0]
    assert holding["quantity"] == 4
    assert holding["invested"] == 62
    assert holding["buy_commission"] == 2
    hidden = anon.select("foreign_holding_adjustments", token=user_b.token, portfolio_id=f"eq.{portfolio}")
    assert hidden.ok
    assert hidden.json() == []


def test_dividend_import_credits_reported_net_once(
    anon: SupabaseRest, foreign_owner: AuthUser, user_b: AuthUser,
) -> None:
    token = foreign_owner.token
    portfolio = anon.insert("portfolios", {"name": "pytest-Dividends"}, token=token).json()[0]["id"]
    row = {
        "entry_date": "2026-07-01", "symbol": "SAMPLE", "name": "Sample Holdings", "side": "dividend",
        "gross_amount": "1.25", "tax_withheld": "0.25", "amount": "1.00",
    }
    args = {"target_portfolio": portfolio, "ledger": "wallet", "operation": "import", "entries": [row]}
    assert anon.rpc("write_foreign_ledger", {**args, "preview": True}, token=user_b.token).status_code == 403

    def select(table, as_user=token):
        result = anon.select(table, token=as_user, portfolio_id=f"eq.{portfolio}")
        assert result.ok, result.text
        return result.json()

    preview = anon.rpc("write_foreign_ledger", {**args, "preview": True}, token=token)
    assert preview.ok, preview.text
    assert Decimal(preview.json()["balance"]) == Decimal("1.00")
    assert select("foreign_wallet_movements") == []
    applied = anon.rpc("write_foreign_ledger", {**args, "expected": preview.json()}, token=token)
    assert applied.ok, applied.text
    duplicate = anon.rpc("write_foreign_ledger", {**args, "preview": True}, token=token)
    assert duplicate.ok
    assert duplicate.json()["skipped"] == [1]
    repeated = anon.rpc("write_foreign_ledger", {**args, "expected": duplicate.json()}, token=token)
    assert repeated.ok
    assert repeated.json()["added"] == 0
    movement, = select("foreign_wallet_movements")
    assert movement["name"] == "Sample Holdings"
    assert movement["symbol"] == "SAMPLE"
    assert movement["gross_amount"] == 1.25
    assert movement["tax_withheld"] == 0.25
    assert movement["inr_amount"] is None
    assert movement["exchange_rate"] is None
    assert select("v_foreign_wallet_balances")[0]["balance"] == 1
    assert select("v_foreign_wallet_balances", user_b.token) == []

    edit = {**args, "operation": "edit", "entry_id": movement["id"],
            "entries": [{**row, "exchange_rate": "92.3456"}]}
    assert anon.rpc("write_foreign_ledger", edit, token=user_b.token).status_code == 403
    edited = anon.rpc("write_foreign_ledger", edit, token=token)
    assert edited.ok, edited.text
    assert select("foreign_wallet_movements")[0]["exchange_rate"] == 92.3456
    assert select("v_foreign_wallet_balances")[0]["balance"] == 1
    duplicate_after_edit = anon.rpc("write_foreign_ledger", {**args, "preview": True}, token=token)
    assert duplicate_after_edit.ok
    assert duplicate_after_edit.json()["skipped"] == [1]
    clear = anon.rpc("write_foreign_ledger", {**edit, "entries": [row]}, token=token)
    assert clear.ok, clear.text
    assert select("foreign_wallet_movements")[0]["exchange_rate"] is None

    invalid = {**row, "inr_amount": "1000"}
    failed = anon.rpc("write_foreign_ledger", {**args, "preview": True, "entries": [invalid]}, token=token)
    assert not failed.ok
    assert len(select("foreign_wallet_movements")) == 1
