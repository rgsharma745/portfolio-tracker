"""ESPP wallet and settlement invariants through the normal Supabase API."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest

from lib.supabase_rest import SupabaseRest

from .conftest import AuthUser, _make_user
from .test_equity import sale_args
from .test_rls import insert_ok


@pytest.fixture
def espp_owner(service: SupabaseRest, anon: SupabaseRest) -> Iterator[AuthUser]:
    yield from _make_user(service, anon)


def test_overlapping_offerings_refund_delivery_and_sale(anon: SupabaseRest, espp_owner: AuthUser) -> None:
    t = espp_owner.token
    portfolio = insert_ok(anon, t, "portfolios", {"name": "ESPP test"})["id"]
    security = insert_ok(anon, t, "equity_securities", {"name": "Sample plan", "symbol": "ESPPTEST"})["id"]
    row = {"portfolio_id": portfolio}
    wallet = insert_ok(anon, t, "espp_wallets", {
        **row, "security_id": security, "mode": "offering", "currency": "INR", "tracked_from": "2024-12-01",
    })["id"]
    base = {**row, "wallet_id": wallet}
    first, second = [
        insert_ok(anon, t, "espp_offerings", {
            **base, "label": label, "starts_on": start, "ends_on": end,
            "first_purchase_on": "2025-12-01",
        })["id"]
        for label, start, end in [
            ("December cycle", "2024-12-01", "2025-12-01"),
            ("June cycle", "2025-06-01", "2026-06-01"),
        ]
    ]
    deposit = insert_ok(anon, t, "espp_wallet_entries", {
        **base, "offering_id": first, "kind": "deduction", "posted_on": "2025-11-01", "amount": 6000,
    })["id"]
    transfer = insert_ok(anon, t, "espp_wallet_entries", {
        **base, "offering_id": first, "to_offering_id": second, "kind": "transfer",
        "posted_on": "2025-11-10", "amount": 1800,
    })["id"]
    common = {
        **base, "purchased_on": "2025-12-01", "scheduled_on": "2025-12-01", "funded_on": "2025-12-01",
        "currency": "USD", "price": 10, "quantity": 2,
    }
    bought = insert_ok(anon, t, "espp_purchases", {
        **common, "offering_id": first, "wallet_amount": 3800, "refund_on": "2025-12-02",
        "refund_amount": 400, "tax_basis_inr": 4100, "tax_units": 0.5, "tax_paid_inr": 500,
    })["id"]
    other = insert_ok(anon, t, "espp_purchases", {
        **common, "offering_id": second, "wallet_amount": 1800, "delivered_on": "2025-12-01",
    })["id"]
    pending = anon.select("v_espp_lots", token=t, id=f"eq.{bought}").json()[0]
    assert pending["pending_cost_inr"] == 3800
    assert anon.update("espp_purchases", {"tax_units": 2}, token=t, id=f"eq.{bought}").ok
    empty = anon.select("v_espp_lots", token=t, id=f"eq.{bought}").json()[0]
    assert empty["basis_per_share_inr"] is None
    assert empty["pending_cost_inr"] == empty["held_basis_inr"] == 0
    assert anon.update("espp_purchases", {"tax_units": 0.5}, token=t, id=f"eq.{bought}").ok
    balance = anon.select("v_espp_wallet_values", token=t, id=f"eq.{wallet}").json()[0]
    assert balance["balance"] == 0
    assert not anon.delete("espp_wallet_entries", token=t, id=f"eq.{transfer}").ok
    assert not anon.update("espp_wallet_entries", {"amount": 5999}, token=t, id=f"eq.{deposit}").ok

    sale = sale_args(portfolio, security, [
        {"espp_purchase_id": bought, "quantity": 1},
        {"espp_purchase_id": other, "quantity": 1},
    ], p_bank_inr=6000, p_bank_on="2026-01-05")
    assert not anon.rpc("save_equity_sale", sale, token=t).ok
    assert anon.select("equity_sales", token=t, id=f"eq.{sale['p_id']}").json() == []
    assert anon.update("espp_purchases", {"delivered_on": "2025-12-03"}, token=t, id=f"eq.{bought}").ok
    delivered = anon.select("v_espp_lots", token=t, id=f"eq.{bought}").json()[0]
    assert delivered["held_units"] == 1.5
    assert delivered["held_basis_inr"] == 3800
    for _ in range(2):
        result = anon.rpc("save_equity_sale", sale, token=t)
        assert result.ok, result.text
    lot = anon.select("v_espp_lots", token=t, id=f"eq.{bought}").json()[0]
    assert lot["held_units"] == 0.5
    assert lot["held_basis_inr"] == pytest.approx(3800 / 3)
    assert not anon.update("espp_purchases", {"tax_units": 1.5}, token=t, id=f"eq.{bought}").ok
    details = anon.select("v_equity_sale_details", token=t, sale_id=f"eq.{sale['p_id']}").json()
    sold = next(r for r in details if r["espp_purchase_id"] == bought)
    assert sold["basis_inr"] + lot["held_basis_inr"] == pytest.approx(3800)
    assert sum(r["realized_inr"] for r in details) == pytest.approx(6000 - 3800 / 1.5 - 900)
    assert next(r for r in details if r["espp_purchase_id"] == bought)["tax_realized_inr"] == 950
    assert not anon.update("espp_purchases", {"quantity": 0.5}, token=t, id=f"eq.{bought}").ok
    assert not anon.delete("espp_purchases", token=t, id=f"eq.{bought}").ok

    args = {**common, "offering_id": second, "wallet_amount": 1, "id": str(uuid4())}
    assert not anon.insert("espp_purchases", args, token=t).ok
    assert anon.delete("portfolios", token=t, id=f"eq.{portfolio}").ok


def test_concurrent_purchases_cannot_overspend(anon: SupabaseRest, espp_owner: AuthUser) -> None:
    t = espp_owner.token
    p = insert_ok(anon, t, "portfolios", {"name": "Shared payroll"})["id"]
    s = insert_ok(anon, t, "equity_securities", {"name": "Second issuer", "symbol": "ESPPPOOL"})["id"]
    w = insert_ok(anon, t, "espp_wallets", {
        "portfolio_id": p, "security_id": s, "mode": "pooled", "currency": "USD", "tracked_from": "2025-01-01",
    })["id"]
    base = {"portfolio_id": p, "wallet_id": w}
    o = insert_ok(anon, t, "espp_offerings", {
        **base, "label": "Cycle A", "starts_on": "2025-01-01", "ends_on": "2026-01-01",
    })["id"]
    insert_ok(anon, t, "espp_wallet_entries", {**base, "kind": "deduction", "posted_on": "2025-01-01", "amount": 60})

    def buy(_: int) -> bool:
        api = SupabaseRest(anon.url, anon.key)
        return api.insert("espp_purchases", {
            **base, "offering_id": o, "purchased_on": "2025-02-01", "funded_on": "2025-02-01",
            "quantity": 1, "price": 40, "currency": "USD", "wallet_amount": 40,
        }, token=t).ok

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(buy, range(2))) == [False, True]
    assert anon.select("v_espp_wallet_values", token=t, id=f"eq.{w}").json()[0]["balance"] == 20
    assert anon.delete("portfolios", token=t, id=f"eq.{p}").ok
