"""request_cams_sync, await_cams_statement, check_cams_sync and import_cams_sync against the local database."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime, timedelta
from typing import Any

import pytest

from lib.supabase_rest import SupabaseRest

from .conftest import AuthUser
from .test_connections import CAMS, save


@pytest.fixture
def portfolio(anon: SupabaseRest, user_a: AuthUser) -> Iterator[str]:
    response = anon.insert("portfolios", {"name": "pytest-cams"}, token=user_a.token)
    assert response.status_code == 201, response.text
    id_ = response.json()[0]["id"]
    try:
        save(anon, user_a, id_, "save_cams_investor", CAMS)
        yield id_
    finally:
        anon.delete("settings", key="eq.mf_sync", token=user_a.token).raise_for_status()
        anon.delete("portfolios", id=f"eq.{id_}", token=user_a.token).raise_for_status()


def request(anon: SupabaseRest, token: str | None, portfolio: str, **overrides: str) -> Any:
    args = {"p_portfolio": portfolio, "p_from_date": "2025-01-01", **overrides}
    return anon.rpc("request_cams_sync", args, token=token)


def sync_row(service: SupabaseRest, portfolio: str) -> dict[str, Any]:
    return service.select("cams_syncs", portfolio_id=f"eq.{portfolio}").json()[0]


def change(service: SupabaseRest, id_: str, **values: Any) -> None:
    service.update("cams_syncs", values, id=f"eq.{id_}").raise_for_status()


def mf_sync(anon: SupabaseRest, token: str) -> dict[str, Any]:
    return anon.select("settings", token=token, key="eq.mf_sync").json()[0]["value"]


def minutes_ago(minutes: int) -> str:
    return (datetime.now().astimezone() - timedelta(minutes=minutes)).isoformat()


def transaction(key: str = "b", **overrides: Any) -> dict[str, Any]:
    return {
        "source_key": key * 64, "scheme_code": "100001", "scheme_name": "Sample Fund", "folio": "pytest-1",
        "transaction_date": "2026-01-05", "transaction_type": "PURCHASE", "description": "Purchase",
        "amount": "100.10", "units": "10.123456", "nav": "9.887654", "balance": "10.123456", **overrides,
    }


def position(**overrides: Any) -> dict[str, Any]:
    return {
        "scheme_code": "100001", "scheme_name": "Sample Fund", "folio": "pytest-1",
        "units": "10.1234", "invested": "100.10", **overrides,
    }


def ready(service: SupabaseRest, portfolio: str, preview: dict[str, Any]) -> dict[str, str]:
    row = sync_row(service, portfolio)
    change(service, row["id"], status="ready", preview=preview)
    return {"p_sync": row["id"], "p_request": row["request_id"]}


def test_request_queues_once_every_30_minutes(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    assert request(anon, user_a.token, portfolio).json()[0]["claimed"] is True
    first = sync_row(service, portfolio)
    assert (first["status"], first["from_date"]) == ("queued", "2025-01-01")
    assert request(anon, user_a.token, portfolio).json()[0]["claimed"] is False

    change(service, first["id"], started_at=minutes_ago(31), status="failed", message="old")
    assert request(anon, user_a.token, portfolio).json()[0]["claimed"] is True
    second = sync_row(service, portfolio)
    assert (second["id"], second["status"], second["message"]) == (first["id"], "queued", None)
    assert second["request_id"] != first["request_id"]


def test_each_request_chooses_its_runner(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    def check() -> dict[str, Any]:
        return anon.rpc("check_cams_sync", {"p_portfolio": portfolio}, token=user_a.token).json()[0]

    request(anon, user_a.token, portfolio)
    row = sync_row(service, portfolio)
    assert row["runner"] == "github"  # What a request that does not say gets.
    change(service, row["id"], started_at=minutes_ago(31))
    assert request(anon, user_a.token, portfolio, p_runner="server").json()[0]["claimed"] is True
    assert sync_row(service, portfolio)["runner"] == "server"
    # A refused request leaves the running one where it is.
    assert request(anon, user_a.token, portfolio, p_runner="github").json()[0]["claimed"] is False
    assert sync_row(service, portfolio)["runner"] == "server"
    change(service, row["id"], status="waiting", started_at=minutes_ago(16))
    assert [(c["claimed"], c["runner"]) for c in (check(), check())] == [(True, "server"), (False, "server")]


def test_request_validates_owner_and_input(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser, portfolio: str
) -> None:
    assert request(anon, None, portfolio).status_code in (401, 403)
    assert request(anon, user_b.token, portfolio).status_code == 403
    assert request(anon, user_a.token, portfolio, p_runner="laptop").status_code == 400
    assert request(anon, user_a.token, portfolio, p_from_date="2999-01-01").status_code == 400
    assert anon.select("cams_syncs", token=user_a.token, portfolio_id=f"eq.{portfolio}").json() == []


def await_statement(anon: SupabaseRest, token: str | None, portfolio: str, **overrides: str) -> Any:
    args = {
        "p_portfolio": portfolio, "p_from_date": "2025-01-01",
        "p_to_date": "2025-12-31", "p_runner": "server", **overrides,
    }
    return anon.rpc("await_cams_statement", args, token=token)


def test_a_statement_requested_by_hand_starts_as_waiting(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    assert await_statement(anon, user_a.token, portfolio).json()[0]["claimed"] is True
    row = sync_row(service, portfolio)
    assert (row["method"], row["status"], row["runner"]) == ("manual", "waiting", "server")
    assert (row["from_date"], row["to_date"]) == ("2025-01-01", "2025-12-31")
    assert row["requested_at"] is not None
    # The automatic request keeps its 30 minutes, and takes the row back afterwards.
    assert request(anon, user_a.token, portfolio).json()[0]["claimed"] is False
    change(service, row["id"], started_at=minutes_ago(31))
    assert request(anon, user_a.token, portfolio).json()[0]["claimed"] is True
    after = sync_row(service, portfolio)
    assert (after["method"], after["status"], after["requested_at"]) == ("automatic", "queued", None)


@pytest.mark.parametrize(("status", "minutes", "claimed"), [
    ("failed", 0, True), ("imported", 0, True),
    ("queued", 14, False), ("requesting", 14, False), ("waiting", 14, False), ("waiting", 16, True),
])
def test_only_a_sync_in_progress_holds_back_a_manual_one(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, portfolio: str,
    status: str, minutes: int, claimed: bool,
) -> None:
    request(anon, user_a.token, portfolio)
    before = sync_row(service, portfolio)
    change(service, before["id"], status=status, started_at=minutes_ago(minutes), message="old")
    assert await_statement(anon, user_a.token, portfolio).json()[0]["claimed"] is claimed
    after = sync_row(service, portfolio)
    assert (after["request_id"] != before["request_id"]) is claimed
    assert after["status"] == ("waiting" if claimed else status)
    assert after["message"] == (None if claimed else "old")


def test_awaiting_a_statement_validates_owner_and_input(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser, portfolio: str
) -> None:
    assert await_statement(anon, None, portfolio).status_code in (401, 403)
    assert await_statement(anon, user_b.token, portfolio).status_code == 403
    for bad in (
        {"p_runner": "laptop"}, {"p_from_date": "2999-01-01"},
        {"p_to_date": "2999-01-01"}, {"p_to_date": "2024-12-31"},
    ):
        assert await_statement(anon, user_a.token, portfolio, **bad).status_code == 400
    assert anon.select("cams_syncs", token=user_a.token, portfolio_id=f"eq.{portfolio}").json() == []


def test_check_needs_a_waiting_sync_and_keeps_the_request(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    def check() -> Any:
        return anon.rpc("check_cams_sync", {"p_portfolio": portfolio}, token=user_a.token)

    request(anon, user_a.token, portfolio)
    assert check().status_code == 400
    row = sync_row(service, portfolio)
    change(service, row["id"], status="waiting")
    change(service, row["id"], started_at=minutes_ago(14))
    assert check().json()[0]["claimed"] is False
    change(service, row["id"], started_at=minutes_ago(16))
    assert request(anon, user_a.token, portfolio).json()[0]["claimed"] is False
    assert check().json()[0]["claimed"] is True
    after = sync_row(service, portfolio)
    assert (after["status"], after["request_id"]) == ("waiting", row["request_id"])


def test_import_adds_updates_and_clears_the_preview(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, user_b: AuthUser, portfolio: str
) -> None:
    token = user_a.token
    existing = anon.insert("mf_holdings", {
        "portfolio_id": portfolio, "scheme_code": "100001", "scheme_name": "My own name",
        "units": 1, "invested": 1,
    }, token=token).json()[0]["id"]
    # The entry of an older id, from before syncs were kept by portfolio, stays.
    other = {"at": "2026-01-01T00:00:00.000Z", "portfolioId": portfolio, "holdings": 1, "deleted": 0}
    anon.insert("settings", {"key": "mf_sync", "value": {"two": other}}, token=token).raise_for_status()
    request(anon, token, portfolio)
    args = ready(service, portfolio, {
        "transactions": [transaction(stamp_duty="0.01"), transaction("e", amount="-5")],
        "holdings": [
            position(id=existing, current_units="1", current_invested="1"),
            position(scheme_code="100002", scheme_name="Closed Fund", units="0", invested="0"),
        ],
    })
    assert anon.rpc("import_cams_sync", args).status_code in (401, 403)
    assert anon.rpc("import_cams_sync", args, token=user_b.token).status_code == 400

    result = anon.rpc("import_cams_sync", args, token=token)
    assert (result.status_code, result.json()) == (200, 2), result.text
    holdings = {
        row["scheme_name"]: (row["folio"], row["units"], row["invested"])
        for row in anon.select("mf_holdings", token=token, portfolio_id=f"eq.{portfolio}").json()
    }
    assert holdings == {"My own name": ("pytest-1", 10.1234, 100.1), "Closed Fund": ("pytest-1", 0, 0)}
    saved = anon.select("mf_transactions", token=token, portfolio_id=f"eq.{portfolio}").json()
    assert sorted((row["amount"], row["units"], row["stamp_duty"]) for row in saved) == [
        (-5, 10.123456, None), (100.1, 10.123456, 0.01),
    ]
    row = sync_row(service, portfolio)
    assert (row["status"], row["preview"]) == ("imported", None)
    last = mf_sync(anon, token)
    imported_at = datetime.fromisoformat(last[portfolio].pop("at"))
    assert abs(datetime.now().astimezone() - imported_at) < timedelta(minutes=5)
    assert last[portfolio] == {"portfolioId": portfolio, "holdings": 2, "deleted": 0}
    assert last["two"] == other
    assert anon.rpc("import_cams_sync", args, token=token).status_code == 400


def test_import_rolls_back_if_a_holding_was_deleted(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    request(anon, user_a.token, portfolio)
    args = ready(service, portfolio, {
        "transactions": [transaction("c")],
        "holdings": [position(id="00000000-0000-4000-8000-000000000000")],
    })
    result = anon.rpc("import_cams_sync", args, token=user_a.token)
    assert result.status_code == 400
    assert "Sync again" in result.json()["message"]
    assert anon.select("mf_transactions", token=user_a.token, portfolio_id=f"eq.{portfolio}").json() == []
    assert sync_row(service, portfolio)["status"] == "ready"


def test_import_never_moves_a_transaction_between_portfolios(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    token = user_a.token
    other = anon.insert("portfolios", {"name": "pytest-cams-other"}, token=token).json()[0]["id"]
    try:
        anon.insert("mf_transactions", {**transaction("d"), "portfolio_id": other}, token=token).raise_for_status()
        request(anon, token, portfolio)
        args = ready(service, portfolio, {"transactions": [transaction("d")], "holdings": [position()]})
        assert anon.rpc("import_cams_sync", args, token=token).status_code == 409
        assert anon.select("mf_holdings", token=token, portfolio_id=f"eq.{portfolio}").json() == []
    finally:
        anon.delete("portfolios", id=f"eq.{other}", token=token).raise_for_status()


def test_an_older_request_cannot_be_imported(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    request(anon, user_a.token, portfolio)
    args = ready(service, portfolio, {"transactions": [], "holdings": [position()]})
    args["p_request"] = "00000000-0000-4000-8000-000000000000"
    assert anon.rpc("import_cams_sync", args, token=user_a.token).status_code == 400


def test_a_portfolio_without_a_connection_cannot_sync(
    anon: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    anon.delete("cams_investors", portfolio_id=f"eq.{portfolio}", token=user_a.token).raise_for_status()
    for refused in (request(anon, user_a.token, portfolio), await_statement(anon, user_a.token, portfolio)):
        assert refused.status_code == 400
        assert "Settings › Connections" in refused.json()["message"]
    assert anon.select("cams_syncs", token=user_a.token, portfolio_id=f"eq.{portfolio}").json() == []
