"""Unit and integration tests for XIRR solver and jobs.compute_xirr."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any

import pytest
import requests

from jobs import compute_xirr
from lib.calc import dec
from lib.jobs import fetch_all
from lib.supabase_rest import SupabaseRest
from lib.xirr import xirr

from .conftest import AuthUser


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


def test_mf_cash_flows_include_stamp_duty() -> None:
    row = {"transaction_date": "2025-01-01", "transaction_type": "PURCHASE", "amount": "1999.90"}
    flows = compute_xirr._mf_cash_flows([{**row, "stamp_duty": "0.10"}, row])
    assert [amount for _, amount in flows] == [dec("-2000"), dec("-1999.90")]


def test_mf_cash_flows_follow_the_sign_of_a_reversal() -> None:
    row = {"transaction_date": "2025-01-01", "transaction_type": "REVERSAL"}
    rows = [{**row, "amount": amount} for amount in ("-500", "500", "0", None)]
    for directions in (compute_xirr.EXTERNAL_FLOWS, compute_xirr.LIVE_FLOWS):
        flows = compute_xirr._mf_cash_flows(rows, directions)
        assert [amount for _, amount in flows] == [dec("500"), dec("-500")]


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


@dataclass(frozen=True)
class OneOwner(SupabaseRest):
    """The service client, limited to one owner's rows.

    The job replaces XIRR for every owner. Without this, the test's fixed date would also
    overwrite the results of the other users in the local database.
    """

    owner_id: str

    def request(self, method: str, path: str, **kwargs: Any) -> requests.Response:
        table = path.removeprefix("/rest/v1/")
        if method in ("GET", "DELETE") and table not in ("mf_nav_latest", "nps_nav_latest"):
            kwargs["params"] = {**(kwargs.get("params") or {}), "owner_id": f"eq.{self.owner_id}"}
        return super().request(method, path, **kwargs)


def _saved_xirr(service: SupabaseRest, table: str, owner_id: str) -> list[dict[str, Any]]:
    """Every other owner's saved rows."""
    return fetch_all(service, table, page_by="id", owner_id=f"neq.{owner_id}")


def test_compute_xirr_job_round_trip(
    service: SupabaseRest,
    anon: SupabaseRest,
    user_a: AuthUser,
) -> None:
    # Seed minimal MF & NPS data via service role, run compute_xirr.work, and verify rows.
    # Clean up via portfolio cascade at the end.
    token = user_a.token
    db = OneOwner(service.url, service.key, user_a.id)
    others = {table: _saved_xirr(service, table, user_a.id) for table in ("mf_xirr", "nps_xirr")}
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
            "description": "Purchase", "amount": 999.95, "stamp_duty": 0.05, "units": 10,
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

        summary = compute_xirr.work(db, today=date(2026, 1, 1))
        assert summary["as_of"] == "2026-01-01"
        assert summary["mf_rows"] >= 3
        assert summary["nps_rows"] >= 3
        for table, rows in others.items():
            # Compared outside the assert, so a failure does not print anyone's rows.
            unchanged = _saved_xirr(service, table, user_a.id) == rows
            assert unchanged, f"the test changed another owner's {table}"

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


def test_xirr_bisection_and_bounds() -> None:
    # Extreme loss where Newton overshoots <= -1.0, falling back to bisection.
    r = xirr([("2025-01-01", -1000), ("2026-01-01", 10)])
    assert r is not None
    assert float(r) == pytest.approx(-0.99, abs=1e-4)

    # Return outside [LOW, HIGH] cannot be solved.
    assert xirr([("2025-01-01", -1), ("2025-01-02", 1_000_000)]) is None


def test_compute_xirr_edge_cases_and_mocked_work() -> None:
    from types import SimpleNamespace
    from lib.jobs import JobError

    assert compute_xirr._compute_mf_rows_for_owner("o1", [], [], [], "2026-01-01") == []
    assert compute_xirr._compute_nps_rows_for_owner("o1", [], [], [], {}, "2026-01-01") == []
    assert (
        compute_xirr._nps_xirr_for(
            [{"portfolio_id": "p1", "account": "A1", "scheme_code": "SM1", "units": "10"}],
            [{"portfolio_id": "p1", "account": "A1", "contribution_date": "2025-01-01", "amount": "100"}],
            {},
            "2026-01-01",
        )
        is None
    )

    class FakeDb:
        def __init__(self, fail_delete: bool = False) -> None:
            self.fail_delete = fail_delete
            self.upserts: list[tuple[str, int]] = []
            self._data: dict[str, list[dict[str, object]]] = {
                "portfolios": [{"id": "p1", "owner_id": "o1", "is_active": True}],
                "mf_holdings": [
                    {
                        "id": "h1",
                        "owner_id": "o1",
                        "portfolio_id": "p1",
                        "folio": "F1",
                        "scheme_code": "1001",
                        "scheme_name": "Fund A",
                        "units": "10",
                    }
                ],
                "mf_nav_latest": [{"scheme_code": "1001", "nav": "120"}],
                "mf_transactions": [
                    {
                        "owner_id": "o1",
                        "portfolio_id": "p1",
                        "folio": "F1",
                        "scheme_code": "1001",
                        "scheme_name": "Fund A",
                        "transaction_date": "2025-01-01",
                        "transaction_type": "PURCHASE",
                        "amount": "1000",
                    }
                ],
                "nps_holdings": [
                    {"owner_id": "o1", "portfolio_id": "p1", "account": "PRAN1", "scheme_code": "SM1", "units": "100"}
                ],
                "nps_contributions": [
                    {
                        "owner_id": "o1",
                        "portfolio_id": "p1",
                        "account": "PRAN1",
                        "contribution_date": "2025-01-01",
                        "amount": "1000",
                    }
                ],
                "nps_nav_latest": [{"scheme_code": "SM1", "nav": "11.5"}],
            }

        def request(self, method: str, path: str, **kwargs: object) -> SimpleNamespace:
            table = path.removeprefix("/rest/v1/")
            if method == "GET":
                rows = self._data.get(table, [])
                return SimpleNamespace(status_code=200, json=lambda r=rows: r)
            if method == "DELETE":
                return SimpleNamespace(status_code=500 if self.fail_delete else 204, json=lambda: [])
            if method == "POST":
                body = kwargs.get("json")
                if isinstance(body, list):
                    self.upserts.append((table, len(body)))
            return SimpleNamespace(status_code=200, json=lambda: [])

        def upsert(self, table: str, rows: list[dict[str, object]], **_: object) -> None:
            self.upserts.append((table, len(rows)))

    db = FakeDb()
    summary = compute_xirr.work(db, today=date(2026, 1, 1))  # type: ignore[arg-type]
    assert summary == {"as_of": "2026-01-01", "mf_rows": 3, "nps_rows": 3}
    assert db.upserts == [("mf_xirr", 3), ("nps_xirr", 3)]

    failing_db = FakeDb(fail_delete=True)
    with pytest.raises(JobError):
        compute_xirr._replace_table(failing_db, "mf_xirr", [])  # type: ignore[arg-type]
