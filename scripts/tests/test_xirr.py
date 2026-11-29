"""Unit and integration tests for XIRR solver and jobs.compute_xirr."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest

from jobs import compute_xirr
from lib.supabase_rest import SupabaseRest
from lib.xirr import xirr


def test_xirr_matches_excel_example() -> None:
    # Microsoft's XIRR help page: =XIRR(values, dates) = 0.373362535
    r = xirr([
        ("2008-01-01", -10000),
        ("2008-03-01", 2750),
        ("2008-10-30", 4250),
        ("2009-02-15", 3250),
        ("2009-04-01", 2750),
    ])
    assert r is not None
    assert abs(float(r) - 0.373362535) < 1e-5


def test_xirr_edge_cases() -> None:
    assert xirr([]) is None
    assert xirr([("2025-01-01", -1000)]) is None
    assert xirr([("2025-01-01", -1000), ("2026-01-01", -500)]) is None
    assert xirr([("2025-01-01", 1000), ("2026-01-01", 500)]) is None
    assert xirr([("2025-01-01", -1000), ("2025-01-01", 1100)]) is None
    r = xirr([("2025-01-01", -1000), ("2026-01-01", 0), ("2026-01-01", 1100)])
    assert r == Decimal("0.100000")


def test_compute_mf_and_nps_xirr_helpers() -> None:
    mf_holdings = [
        {
            "id": "h1",
            "portfolio_id": "p1",
            "folio": "F1",
            "scheme_code": "1001",
            "scheme_name": "Fund A",
            "units": "10",
            "_value": Decimal("1200"),
        },
        {
            "id": "h2",
            "portfolio_id": "p1",
            "folio": "F2",
            "scheme_code": "1002",
            "scheme_name": "Fund B",
            "units": "0",
            "_value": Decimal("0"),
        },
    ]
    mf_txs = [
        {
            "portfolio_id": "p1",
            "folio": "F1",
            "scheme_code": "1001",
            "scheme_name": "Fund A",
            "transaction_date": "2025-01-01",
            "transaction_type": "PURCHASE",
            "amount": "1000",
        },
        {
            "portfolio_id": "p1",
            "folio": "F2",
            "scheme_code": "1002",
            "scheme_name": "Fund B",
            "transaction_date": "2025-01-01",
            "transaction_type": "PURCHASE",
            "amount": "1000",
        },
        {
            "portfolio_id": "p1",
            "folio": "F2",
            "scheme_code": "1002",
            "scheme_name": "Fund B",
            "transaction_date": "2026-01-01",
            "transaction_type": "REDEMPTION",
            "amount": "1100",
        },
    ]
    mf_rows = compute_xirr._compute_mf_rows_for_owner(
        "owner-1", ["p1"], mf_holdings, mf_txs, "2026-01-01"
    )
    by_scope = {(r["scope"], r["portfolio_id"], r["holding_id"]): r for r in mf_rows}
    assert by_scope[("all", None, None)]["live_xirr"] == "0.200000"
    assert by_scope[("all", None, None)]["xirr"] == "0.150000"
    assert by_scope[("portfolio", "p1", None)]["live_xirr"] == "0.200000"
    assert by_scope[("position", "p1", "h1")]["xirr"] == "0.200000"
    assert by_scope[("position", "p1", "h2")]["xirr"] == "0.100000"

    nps_holdings = [
        {"portfolio_id": "p1", "account": "PRAN1", "scheme_code": "SM1", "units": "100"},
    ]
    nps_contribs = [
        {"portfolio_id": "p1", "account": "PRAN1", "contribution_date": "2025-01-01", "amount": "1000"},
    ]
    nps_rows = compute_xirr._compute_nps_rows_for_owner(
        "owner-1", ["p1"], nps_holdings, nps_contribs, {"SM1": Decimal("11.5")}, "2026-01-01"
    )
    nps_by_scope = {(r["scope"], r["portfolio_id"], r["account"]): r for r in nps_rows}
    assert nps_by_scope[("all", None, None)]["xirr"] == "0.150000"
    assert nps_by_scope[("portfolio", "p1", None)]["xirr"] == "0.150000"
    assert nps_by_scope[("account", "p1", "PRAN1")]["xirr"] == "0.150000"


def test_compute_xirr_job_round_trip(
    service: SupabaseRest,
    anon: SupabaseRest,
    user_a: object,
) -> None:
    # Seed minimal MF & NPS data via service role, run compute_xirr.work, and verify rows.
    # Clean up via portfolio cascade at the end.
    token = getattr(user_a, "token")
    p_resp = anon.insert("portfolios", {"name": "Pytest XIRR"}, token=token)
    assert p_resp.status_code == 201
    pid = p_resp.json()[0]["id"]
    try:
        mf_code = "999001"
        nps_code = "SMXIRR99"
        assert service.rpc("upsert_mf_nav", {"p_code": mf_code, "p_nav": "120", "p_date": "2026-01-01"}).status_code in (200, 204)
        assert service.rpc("upsert_nps_nav", {"p_code": nps_code, "p_nav": "15", "p_date": "2026-01-01"}).status_code in (200, 204)

        h_resp = anon.insert("mf_holdings", {
            "portfolio_id": pid, "scheme_code": mf_code, "scheme_name": "XIRR Test Fund",
            "folio": "F100", "units": 10, "invested": 1000,
        }, token=token)
        assert h_resp.status_code == 201
        hid = h_resp.json()[0]["id"]

        tx_resp = anon.insert("mf_transactions", {
            "portfolio_id": pid, "source_key": "x" * 64, "scheme_code": mf_code,
            "scheme_name": "XIRR Test Fund", "folio": "F100",
            "transaction_date": "2025-01-01", "transaction_type": "PURCHASE",
            "description": "Purchase", "amount": 1000, "units": 10,
        }, token=token)
        assert tx_resp.status_code == 201

        assert anon.insert("nps_holdings", {
            "portfolio_id": pid, "account": "PRAN-X", "scheme_class": "E",
            "scheme_code": nps_code, "scheme_name": "NPS XIRR E", "units": 100,
        }, token=token).status_code == 201
        assert anon.insert("nps_contributions", {
            "portfolio_id": pid, "account": "PRAN-X",
            "contribution_date": "2025-01-01", "contributor": "self", "amount": 1000,
        }, token=token).status_code == 201

        summary = compute_xirr.work(service, today=date(2026, 1, 1))
        assert summary["as_of"] == "2026-01-01"
        assert summary["mf_rows"] >= 3
        assert summary["nps_rows"] >= 3

        mf_pos = anon.request("GET", "/rest/v1/mf_xirr", params={"holding_id": f"eq.{hid}"}, token=token).json()
        assert len(mf_pos) == 1
        assert float(mf_pos[0]["xirr"]) == pytest.approx(0.2, abs=1e-5)

        nps_acc = anon.request(
            "GET", "/rest/v1/nps_xirr",
            params={"portfolio_id": f"eq.{pid}", "scope": "eq.account", "account": "eq.PRAN-X"},
            token=token,
        ).json()
        assert len(nps_acc) == 1
        assert float(nps_acc[0]["xirr"]) == pytest.approx(0.5, abs=1e-5)
    finally:
        anon.request("DELETE", "/rest/v1/portfolios", params={"id": f"eq.{pid}"}, token=token)
        anon.request("DELETE", "/rest/v1/mf_xirr", params={"scope": "eq.all"}, token=token)
        anon.request("DELETE", "/rest/v1/nps_xirr", params={"scope": "eq.all"}, token=token)
        service.request("DELETE", "/rest/v1/mf_nav_latest", params={"scheme_code": "eq.999001"})
        service.request("DELETE", "/rest/v1/nps_nav_latest", params={"scheme_code": "eq.SMXIRR99"})
