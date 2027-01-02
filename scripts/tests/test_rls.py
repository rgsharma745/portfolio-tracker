"""Row Level Security and privileges.

User A seeds one row in every owner table; user B (a second login) must not see or change any
of it, through tables or views. Anonymous callers get nothing at all.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from requests import Response

from lib.supabase_rest import SupabaseRest

from .conftest import AuthUser
from .test_connections import CALLS

OWNER_TABLES = [
    "portfolios", "mf_holdings", "stock_holdings", "stock_trades", "savings_accounts",
    "stock_symbol_map",
    "equity_securities", "equity_grants", "equity_schedule", "equity_events", "equity_sales", "equity_sale_lots",
    "espp_wallets", "espp_offerings", "espp_wallet_entries", "espp_purchases",
    "credit_cards", "card_bills", "portfolio_snapshots", "settings", "pf_companies", "pf_entries",
    "ppf_entries", "nps_holdings", "nps_contributions", "fixed_deposits", "insurance_policies",
    "insurance_payments", "expense_categories", "expense_budgets", "recurring_expenses",
    "expense_entries",
    "dividends", "mf_transactions", "mf_xirr", "nps_xirr", "cams_syncs",
    "foreign_companies", "kite_accounts", "cams_investors", "indmoney_accounts",
    "us_syncs", "us_sync_holdings",
]
# Written only through functions, so a direct write is refused outright.
WRITE_PROTECTED = ("equity_sales", "equity_sale_lots", "cams_syncs")
# Added and changed only through functions; the owner may delete a row directly.
UPDATE_PROTECTED = (*WRITE_PROTECTED, "kite_accounts", "cams_investors")
MARKET_TABLES = [
    "mf_nav_latest", "stock_price_latest", "fx_latest", "job_runs", "job_triggers", "nps_nav_latest",
    "fa_prices", "fa_rates",
]
VIEWS = ["v_mf_holdings", "v_stock_holdings", "v_card_bills",
         "v_equity_lots", "v_equity_sale_details", "v_equity_portfolio_values",
         "v_espp_wallet_activity", "v_espp_wallet_values", "v_espp_lots"]


def insert_ok(api: SupabaseRest, token: str, table: str, values: dict[str, Any]) -> dict[str, Any]:
    resp = api.insert(table, values, token=token)
    assert resp.status_code == 201, f"{table}: {resp.status_code} {resp.text}"
    return resp.json()[0]


@pytest.fixture
def csv_portfolio(anon: SupabaseRest, user_a: AuthUser) -> Iterator[str]:
    portfolio = insert_ok(anon, user_a.token, "portfolios", {"name": "pytest-Csv"})["id"]
    try:
        yield portfolio
    finally:
        anon.delete("portfolios", id=f"eq.{portfolio}", token=user_a.token).raise_for_status()


def test_stock_import_is_atomic_and_owner_scoped(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser, csv_portfolio: str,
) -> None:
    token = user_a.token
    portfolio = csv_portfolio
    missing = insert_ok(anon, token, "stock_holdings", {
        "portfolio_id": portfolio, "symbol": "SAMPLEOLD", "quantity": 1,
    })["id"]
    us = insert_ok(anon, token, "stock_holdings", {
        "portfolio_id": portfolio, "market": "US", "currency": "USD", "symbol": "SAMPLEUS",
    })["id"]
    row = {"symbol": "SAMPLENEW", "quantity": 2, "avg_price": 40, "invested": 80}
    args = {"target_portfolio": portfolio, "holdings": [row], "delete_ids": [missing, us]}
    assert anon.rpc("import_indian_stocks", args).status_code in (401, 403, 404)
    assert anon.rpc("import_indian_stocks", args, token=user_b.token).status_code == 403
    assert not anon.rpc(
        "import_indian_stocks", {**args, "holdings": [row, {**row, "quantity": -1}]}, token=token,
    ).ok
    after_failure = anon.select("stock_holdings", portfolio_id=f"eq.{portfolio}", token=token)
    assert {r["symbol"] for r in after_failure.json()} == {"SAMPLEOLD", "SAMPLEUS"}

    result = anon.rpc("import_indian_stocks", args, token=token)
    assert result.ok
    assert result.json() == 1
    after_import = anon.select("stock_holdings", portfolio_id=f"eq.{portfolio}", token=token)
    assert {r["symbol"] for r in after_import.json()} == {"SAMPLENEW", "SAMPLEUS"}


def test_us_holdings_import_is_atomic_owner_scoped_and_refuses_trades(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser, csv_portfolio: str,
) -> None:
    token = user_a.token
    portfolio = csv_portfolio

    def symbols() -> set[str]:
        rows = anon.select("stock_holdings", portfolio_id=f"eq.{portfolio}", token=token)
        return {r["symbol"] for r in rows.json()}

    old = insert_ok(anon, token, "stock_holdings", {
        "portfolio_id": portfolio, "market": "US", "currency": "USD", "symbol": "SMPLOLD", "quantity": 1,
    })["id"]
    indian = insert_ok(anon, token, "stock_holdings", {
        "portfolio_id": portfolio, "symbol": "SAMPLEIN", "quantity": 1,
    })["id"]
    row = {"symbol": "SMPL", "quantity": 1.123456789, "avg_price": 40, "invested": 44.94}
    args = {"target_portfolio": portfolio, "holdings": [row], "delete_ids": [old, indian]}
    assert anon.rpc("import_us_holdings", args).status_code in (401, 403, 404)
    assert anon.rpc("import_us_holdings", args, token=user_b.token).status_code == 403
    for bad in ({**row, "quantity": 0}, {**row, "symbol": "SMPLB", "quantity": None}, row):
        assert not anon.rpc("import_us_holdings", {**args, "holdings": [row, bad]}, token=token).ok
    assert not anon.rpc("import_us_holdings", {**args, "holdings": []}, token=token).ok
    assert symbols() == {"SMPLOLD", "SAMPLEIN"}

    # The Indian holding is not a US one, so it stays even when its ID is sent.
    for deleted in (1, 0):
        result = anon.rpc("import_us_holdings", args, token=token)
        assert result.ok, result.text
        assert result.json() == deleted
        assert symbols() == {"SMPL", "SAMPLEIN"}
    saved = anon.select("v_stock_positions", portfolio_id=f"eq.{portfolio}", symbol="eq.SMPL", token=token)
    assert saved.json()[0]["quantity"] == 1.123456789
    assert saved.json()[0]["currency"] == "USD"

    def cash() -> Any:
        found = anon.select("v_foreign_wallet_balances", portfolio_id=f"eq.{portfolio}", token=token).json()
        return found[0]["balance"] if found else None

    # The broker's cash becomes the wallet balance, and unknown cash leaves it alone.
    assert cash() is None
    assert anon.rpc("import_us_holdings", {**args, "cash": 250.25}, token=token).ok
    assert anon.rpc("import_us_holdings", args, token=token).ok
    assert cash() == 250.25
    assert anon.select("v_foreign_wallet_balances", portfolio_id=f"eq.{portfolio}", token=user_b.token).json() == []

    # Trades wait for a fresh start, which retires the imported holdings; then imports are refused.
    trade = {"entry_date": "2026-12-01", "side": "buy", "symbol": "SMPL", "quantity": "1",
             "price": "40", "amount": "40", "commission": "0"}

    def ledger(operation: str, entries: list[dict[str, Any]], **options: Any) -> Response:
        return anon.rpc("write_foreign_ledger", {
            "target_portfolio": portfolio, "ledger": "trades", "operation": operation,
            "entries": entries, **options,
        }, token=token)

    assert not ledger("add", [trade]).ok
    preview = ledger("start", [], preview=True)
    assert preview.json()["retired"] == 1
    assert ledger("start", [], expected=preview.json()).ok
    assert cash() == 250.25
    # From the first ledger entry the balance is worked out again, without the broker's figure.
    assert ledger("add", [trade]).ok
    assert cash() == -40
    refused = anon.rpc("import_us_holdings", args, token=token)
    assert refused.status_code == 409
    assert refused.json()["code"] == "PT409"
    assert symbols() == {"SAMPLEIN"}


@pytest.fixture(scope="module")
def seeded(anon: SupabaseRest, user_a: AuthUser) -> dict[str, str]:
    """One row per owner table, created by user A through the normal API (owner_id defaults)."""
    t = user_a.token
    p = insert_ok(anon, t, "portfolios", {"name": "pytest-A"})["id"]
    ids = {"portfolios": p}
    ids["mf_holdings"] = insert_ok(anon, t, "mf_holdings", {
        "portfolio_id": p, "scheme_code": "pytest-0", "scheme_name": "Fund", "units": 1, "invested": 10,
    })["id"]
    ids["stock_holdings"] = insert_ok(anon, t, "stock_holdings", {
        "portfolio_id": p, "symbol": "PYTEST", "quantity": 1, "invested": 10,
    })["id"]
    ids["equity_securities"] = insert_ok(anon, t, "equity_securities", {
        "name": "Employer", "symbol": "PYTEST",
    })["id"]
    ids["equity_grants"] = insert_ok(anon, t, "equity_grants", {
        "portfolio_id": p, "security_id": ids["equity_securities"], "kind": "RSU",
        "label": "G1", "granted_on": "2024-01-01", "quantity": 10,
    })["id"]
    ids["equity_schedule"] = insert_ok(anon, t, "equity_schedule", {
        "portfolio_id": p, "grant_id": ids["equity_grants"], "scheduled_on": "2024-06-01", "quantity": 10,
    })["id"]
    ids["equity_events"] = insert_ok(anon, t, "equity_events", {
        "portfolio_id": p, "grant_id": ids["equity_grants"], "schedule_id": ids["equity_schedule"],
        "kind": "vest", "occurred_on": "2024-06-01", "allotted_on": "2024-06-01",
        "quantity": 8, "fmv": 10, "currency": "USD", "fx": 85,
    })["id"]
    ids["equity_sales"] = str(uuid4())
    sale = anon.rpc("save_equity_sale", {
        "p_id": ids["equity_sales"], "p_portfolio": p, "p_security": ids["equity_securities"],
        "p_sold_on": "2025-06-01", "p_price": 15, "p_brokerage": 0, "p_other_fees": 0,
        "p_currency": "USD", "p_fx": 85, "p_lots": [{"event_id": ids["equity_events"], "quantity": 1}],
    }, token=t)
    assert sale.status_code in (200, 204), sale.text
    allocations = anon.select("equity_sale_lots", sale_id=f"eq.{ids['equity_sales']}", token=t)
    allocations.raise_for_status()
    ids["equity_sale_lots"] = allocations.json()[0]["id"]
    ids["espp_wallets"] = insert_ok(anon, t, "espp_wallets", {
        "portfolio_id": p, "security_id": ids["equity_securities"], "currency": "INR",
        "mode": "pooled", "tracked_from": "2025-01-01",
    })["id"]
    wallet = {"portfolio_id": p, "wallet_id": ids["espp_wallets"]}
    ids["espp_offerings"] = insert_ok(anon, t, "espp_offerings", {
        **wallet, "label": "An offering", "starts_on": "2024-01-01", "ends_on": "2025-01-01",
    })["id"]
    ids["espp_wallet_entries"] = insert_ok(anon, t, "espp_wallet_entries", {
        **wallet, "kind": "opening", "posted_on": "2025-01-01", "amount": 123,
    })["id"]
    ids["espp_purchases"] = insert_ok(anon, t, "espp_purchases", {
        **wallet, "offering_id": ids["espp_offerings"], "purchased_on": "2024-12-01",
        "delivered_on": "2024-12-01", "quantity": 1, "price": 10, "currency": "USD",
    })["id"]
    ids["savings_accounts"] = insert_ok(anon, t, "savings_accounts", {
        "portfolio_id": p, "bank": "Bank", "balance": 100,
    })["id"]
    card = insert_ok(anon, t, "credit_cards", {
        "portfolio_id": p, "name": "pytest-card", "bill_day": 14, "due_day": 3,
    })["id"]
    ids["credit_cards"] = card
    ids["card_bills"] = insert_ok(anon, t, "card_bills", {
        "card_id": card, "statement_month": "2026-10-01", "due_date": "2026-11-03", "amount": 500,
    })["id"]
    ids["portfolio_snapshots"] = insert_ok(anon, t, "portfolio_snapshots", {
        "portfolio_id": p, "snap_date": "2026-10-31", "mf_value": 10,
    })["id"]
    ids["settings"] = insert_ok(anon, t, "settings", {"key": "pytest", "value": {"a": 1}})["id"]
    ids["pf_companies"] = insert_ok(anon, t, "pf_companies", {
        "portfolio_id": p, "company": "pytest-co", "start_date": "2024-01-08",
    })["id"]
    ids["pf_entries"] = insert_ok(anon, t, "pf_entries", {
        "portfolio_id": p, "company": "pytest-co", "wage_month": "Oct", "wage_year": 2026,
        "transaction_date": "2026-11-05", "contribution_type": "monthly", "employee_amount": 1800, "employer_amount": 550,
        "pension_amount": 1250,
    })["id"]
    ids["ppf_entries"] = insert_ok(anon, t, "ppf_entries", {
        "portfolio_id": p, "account": "pytest-ppf", "entry_date": "2026-04-05",
        "entry_type": "investment", "amount": 50000,
    })["id"]
    ids["nps_holdings"] = insert_ok(anon, t, "nps_holdings", {
        "portfolio_id": p, "account": "pytest-nps", "scheme_class": "E",
        "scheme_code": "SMPYTEST", "scheme_name": "Pytest Scheme E", "units": 10,
    })["id"]
    ids["nps_contributions"] = insert_ok(anon, t, "nps_contributions", {
        "portfolio_id": p, "account": "pytest-nps", "contribution_date": "2026-04-05",
        "contributor": "self", "amount": 5000,
    })["id"]
    ids["fixed_deposits"] = insert_ok(anon, t, "fixed_deposits", {
        "portfolio_id": p, "bank": "pytest-fd", "start_date": "2026-04-05",
        "maturity_date": "2027-04-05", "principal": 100000, "rate": 7.1,
    })["id"]
    ids["insurance_policies"] = insert_ok(anon, t, "insurance_policies", {
        "portfolio_id": p, "policy_type": "term", "insurer": "pytest-insurer",
        "cover_amount": 10000000, "premium": 12000, "start_date": "2026-04-05",
        "next_due_date": "2027-04-05",
    })["id"]
    ids["insurance_payments"] = insert_ok(anon, t, "insurance_payments", {
        "policy_id": ids["insurance_policies"], "paid_on": "2026-04-05", "amount": 12000,
        "due_date": "2026-04-05",
    })["id"]
    ids["expense_categories"] = insert_ok(anon, t, "expense_categories", {"name": "pytest-food"})["id"]
    spending = {"portfolio_id": p, "category_id": ids["expense_categories"]}
    ids["expense_budgets"] = insert_ok(anon, t, "expense_budgets", {
        **spending, "from_month": "2027-01-01", "amount": 5000,
    })["id"]
    ids["recurring_expenses"] = insert_ok(anon, t, "recurring_expenses", {
        **spending, "amount": 500, "day_of_month": 5, "start_month": "2027-01-01",
    })["id"]
    ids["expense_entries"] = insert_ok(anon, t, "expense_entries", {
        **spending, "spent_on": "2027-01-05", "amount": 500, "paid_by": "upi",
    })["id"]
    ids["stock_trades"] = insert_ok(anon, t, "stock_trades", {
        "portfolio_id": p, "symbol": "PYTEST", "entry_date": "2026-08-01", "side": "buy",
        "quantity": 2, "price": 10.5,
    })["id"]
    ids["stock_symbol_map"] = insert_ok(anon, t, "stock_symbol_map", {
        "trade_symbol": "PYTESTOLD", "holding_symbol": "PYTEST",
    })["id"]
    ids["dividends"] = insert_ok(anon, t, "dividends", {
        "portfolio_id": p, "market": "IN", "symbol": "PYTEST", "paid_on": "2026-08-01",
        "amount_inr": 120,
    })["id"]
    ids["mf_transactions"] = insert_ok(anon, t, "mf_transactions", {
        "portfolio_id": p, "source_key": "a" * 64, "scheme_name": "Fund", "folio": "pytest-folio",
        "transaction_date": "2026-10-01", "transaction_type": "PURCHASE", "description": "pytest",
        "amount": 10, "units": 1,
    })["id"]
    ids["mf_xirr"] = insert_ok(anon, t, "mf_xirr", {
        "scope": "portfolio", "portfolio_id": p, "xirr": "0.123400", "live_xirr": "0.123400",
        "as_of": "2026-10-01",
    })["id"]
    ids["nps_xirr"] = insert_ok(anon, t, "nps_xirr", {
        "scope": "portfolio", "portfolio_id": p, "xirr": "0.110000", "as_of": "2026-10-01",
    })["id"]
    ids["foreign_companies"] = insert_ok(anon, t, "foreign_companies", {
        "symbol": "PYTEST", "name": "Pytest Inc", "country_code": "2",
    })["id"]
    ids["indmoney_accounts"] = insert_ok(anon, t, "indmoney_accounts", {
        "portfolio_id": p, "client_id": "pytest-client",
    })["id"]
    ids["us_syncs"] = insert_ok(anon, t, "us_syncs", {"portfolio_id": p, "cash": 5})["id"]
    ids["us_sync_holdings"] = insert_ok(anon, t, "us_sync_holdings", {
        "portfolio_id": p, "symbol": "PYTEST", "quantity": 1, "avg_price": 10, "invested": 10,
    })["id"]
    for table, (fn, args) in zip(("kite_accounts", "cams_investors"), CALLS, strict=False):
        saved = anon.rpc(fn, {**args, "p_portfolio": p}, token=t)
        assert saved.status_code == 200, saved.text
        ids[table] = saved.json()
    queued = anon.rpc("request_cams_sync", {"p_portfolio": p, "p_from_date": "2026-01-01"}, token=t)
    assert queued.status_code == 200, queued.text
    ids["cams_syncs"] = anon.select("cams_syncs", token=t).json()[0]["id"]
    return ids


def test_us_sync_replaces_trades_in_net_worth_only(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser, csv_portfolio: str,
) -> None:
    token = user_a.token
    mine = {"portfolio_id": f"eq.{csv_portfolio}"}

    def positions(view: str) -> dict[str, float]:
        return {r["symbol"]: r["quantity"] for r in anon.select(view, token=token, **mine).json()}

    def cash(view: str) -> Any:
        found = anon.select(view, token=token, **mine).json()
        assert len(found) <= 1
        return found[0]["balance"] if found else None

    def trade(symbol: str, sequence: int) -> None:
        added = anon.rpc("write_foreign_ledger", {
            "target_portfolio": csv_portfolio, "ledger": "trades", "operation": "add",
            "entries": [{"entry_date": "2026-12-01", "side": "buy", "symbol": symbol, "quantity": "2",
                         "price": "10", "amount": "20", "commission": "1", "sequence_no": sequence}],
        }, token=token)
        assert added.ok, added.text

    insert_ok(anon, token, "stock_holdings", {"portfolio_id": csv_portfolio, "symbol": "SAMPLEIN", "quantity": 1})
    trade("SMPL", 1)
    trades = {"SAMPLEIN": 1, "SMPL": 2}
    assert positions("v_net_worth_positions") == positions("v_stock_positions") == trades
    assert cash("v_net_worth_wallets") == cash("v_foreign_wallet_balances") == -21

    row = {"symbol": "SMPL", "quantity": 2.123456789, "avg_price": 11, "invested": 23.36}
    args = {"target_portfolio": csv_portfolio, "holdings": [row]}
    assert anon.rpc("save_us_sync", args).status_code in (401, 403, 404)
    assert anon.rpc("save_us_sync", args, token=user_b.token).status_code == 403
    # Cash that is not known never reads as zero: the trades' balance stays.
    assert anon.rpc("save_us_sync", args, token=token).ok
    assert cash("v_net_worth_wallets") == -21
    assert anon.rpc("save_us_sync", {**args, "cash": 250.25}, token=token).ok
    assert anon.rpc("save_us_sync", args, token=token).ok
    assert cash("v_net_worth_wallets") == 250.25

    # A bad or empty list changes nothing.
    for bad in ([], [row, row], [row, {**row, "symbol": "SMPLB", "quantity": None}]):
        assert not anon.rpc("save_us_sync", {**args, "holdings": bad, "cash": 1}, token=token).ok
    synced = {"SAMPLEIN": 1, "SMPL": 2.123456789}
    assert positions("v_net_worth_positions") == synced
    assert cash("v_net_worth_wallets") == 250.25
    for view in ("v_net_worth_positions", "v_net_worth_wallets"):
        assert anon.select(view, token=user_b.token, **mine).json() == []
        assert anon.select(view).status_code in (401, 403)

    # Trades keep working beside the sync, and neither changes the other.
    trade("SMPLNEW", 2)
    assert positions("v_stock_positions") == {**trades, "SMPLNEW": 2}
    assert cash("v_foreign_wallet_balances") == -42
    assert positions("v_net_worth_positions") == synced
    assert cash("v_net_worth_wallets") == 250.25

    # The next sync replaces the last one; deleting it brings the trades back.
    assert anon.rpc("save_us_sync", {**args, "holdings": [{**row, "symbol": "SMPLB"}], "cash": 0}, token=token).ok
    assert positions("v_net_worth_positions") == {"SAMPLEIN": 1, "SMPLB": 2.123456789}
    assert cash("v_net_worth_wallets") == 0
    assert anon.delete("us_syncs", token=token, **mine).ok
    assert anon.select("us_sync_holdings", token=token, **mine).json() == []
    assert positions("v_net_worth_positions") == {**trades, "SMPLNEW": 2}
    assert cash("v_net_worth_wallets") == -42


def test_reimport_cannot_move_an_existing_transaction(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, seeded: dict[str, str]
) -> None:
    other = insert_ok(anon, user_a.token, "portfolios", {"name": "pytest-reimport"})["id"]
    values = {
        "owner_id": user_a.id, "portfolio_id": seeded["portfolios"], "source_key": "a" * 64,
        "scheme_name": "Fund", "folio": "pytest-folio", "transaction_date": "2026-10-01",
        "transaction_type": "PURCHASE", "description": "pytest", "amount": 11, "units": 1,
    }

    def upsert(portfolio_id: str) -> Response:
        return service.request(
            "POST", "/rest/v1/mf_transactions",
            params={"on_conflict": "owner_id,source_key"},
            json=[{**values, "portfolio_id": portfolio_id}],
            prefer="resolution=merge-duplicates,return=minimal",
        )

    try:
        assert upsert(seeded["portfolios"]).status_code in (200, 201, 204)
        moved = upsert(other)
        assert moved.status_code == 409
        assert moved.json()["code"] == "23505"
        saved = service.select("mf_transactions", id=f"eq.{seeded['mf_transactions']}").json()[0]
        assert saved["portfolio_id"] == seeded["portfolios"]
        assert saved["amount"] == 11
    finally:
        anon.delete("portfolios", token=user_a.token, id=f"eq.{other}")


@pytest.mark.parametrize("relation", OWNER_TABLES + MARKET_TABLES + VIEWS)
def test_anon_cannot_read(anon: SupabaseRest, relation: str, seeded: dict[str, str]) -> None:
    resp = anon.select(relation)
    assert resp.status_code != 200 or resp.json() == [], f"{relation}: {resp.text}"


@pytest.mark.parametrize("table", OWNER_TABLES + MARKET_TABLES)
def test_anon_has_no_table_privileges(anon: SupabaseRest, table: str) -> None:
    # With "auto expose" off and explicit revokes, anon is refused before RLS is even consulted.
    assert anon.select(table).status_code in (401, 403)


def test_anon_cannot_insert(anon: SupabaseRest) -> None:
    assert anon.insert("portfolios", {"name": "pytest-anon"}).status_code in (401, 403)


@pytest.mark.parametrize("relation", OWNER_TABLES + VIEWS)
def test_owner_sees_own_rows(
    anon: SupabaseRest, user_a: AuthUser, relation: str, seeded: dict[str, str]
) -> None:
    resp = anon.select(relation, token=user_a.token)
    assert resp.status_code == 200, f"{relation}: {resp.text}"
    assert len(resp.json()) == 1, f"{relation}: {resp.text}"


@pytest.mark.parametrize("relation", OWNER_TABLES + VIEWS)
def test_other_user_sees_nothing(
    anon: SupabaseRest, user_b: AuthUser, relation: str, seeded: dict[str, str]
) -> None:
    # Views pass this only because they use security_invoker = true.
    resp = anon.select(relation, token=user_b.token)
    assert resp.status_code == 200, f"{relation}: {resp.text}"
    assert resp.json() == [], f"{relation}: {resp.text}"


@pytest.mark.parametrize("table", OWNER_TABLES)
def test_other_user_cannot_update_or_delete(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser, table: str, seeded: dict[str, str]
) -> None:
    row_filter = {"id": f"eq.{seeded[table]}"}
    updated = anon.update(table, {"owner_id": user_b.id}, token=user_b.token, **row_filter)
    if table in UPDATE_PROTECTED:
        assert updated.status_code == 403
    else:
        assert updated.status_code == 200
        assert updated.json() == []
    deleted = anon.delete(table, token=user_b.token, **row_filter)
    if table in WRITE_PROTECTED:
        assert deleted.status_code == 403
    else:
        assert deleted.status_code == 200
        assert deleted.json() == []
    still_there = anon.select(table, token=user_a.token, **row_filter)
    assert len(still_there.json()) == 1


@pytest.mark.parametrize(("table", "row"), [
    ("fa_prices", {"symbol": "PYTEST", "year": 1990, "closes": {}}),
    ("fa_rates", {"year": 1990, "rates": {}, "source": "sbi"}),
])
def test_schedule_fa_market_data_is_read_only(
    anon: SupabaseRest, user_a: AuthUser, table: str, row: dict[str, Any]
) -> None:
    assert anon.select(table, token=user_a.token).status_code == 200
    assert anon.insert(table, row, token=user_a.token).status_code in (401, 403)
    assert anon.update(table, {"updated_at": "2026-01-01"}, token=user_a.token,
                       year="eq.1990").status_code in (401, 403)
    assert anon.delete(table, token=user_a.token, year="eq.1990").status_code in (401, 403)


def test_cannot_insert_rows_owned_by_someone_else(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser
) -> None:
    resp = anon.insert("portfolios", {"owner_id": user_a.id, "name": "pytest-forged"},
                       token=user_b.token)
    assert resp.status_code in (401, 403), resp.text


@pytest.mark.parametrize("table,row", [
    ("job_runs", {"job": "pytest", "status": "success"}),
    ("mf_nav_latest", {"scheme_code": "pytest-ro", "nav": 1, "nav_date": "2026-10-31"}),
])
def test_job_written_tables_are_read_only_for_users(
    anon: SupabaseRest, user_a: AuthUser, table: str, row: dict[str, Any]
) -> None:
    # Only the jobs (service role) write these; the app just reads them.
    t = user_a.token
    assert anon.select(table, token=t, limit="1").status_code == 200
    assert anon.insert(table, row, token=t).status_code in (401, 403)
    key = "job" if table == "job_runs" else "scheme_code"
    assert anon.update(table, {key: "pytest-x"}, token=t, **{key: "neq.none"}).status_code in (401, 403)
    assert anon.delete(table, token=t, **{key: "neq.none"}).status_code in (401, 403)


def test_authenticated_can_override_market_data(
    anon: SupabaseRest, user_a: AuthUser, test_key: str
) -> None:
    # By design the signed-in owner may write shared market data (manual overrides).
    t = user_a.token
    insert_ok(anon, t, "fx_latest", {"pair": test_key, "rate": 84.5, "rate_date": "2026-10-31",
                                     "is_manual": True})
    assert len(anon.select("fx_latest", token=t, pair=f"eq.{test_key}").json()) == 1
    assert len(anon.delete("fx_latest", token=t, pair=f"eq.{test_key}").json()) == 1


def test_authenticated_can_set_a_manual_nps_nav(
    anon: SupabaseRest, user_a: AuthUser, test_key: str
) -> None:
    t = user_a.token
    insert_ok(anon, t, "nps_nav_latest", {"scheme_code": test_key, "nav": 45.1234,
                                          "nav_date": "2026-10-31", "is_manual": True})
    assert len(anon.delete("nps_nav_latest", token=t, scheme_code=f"eq.{test_key}").json()) == 1
