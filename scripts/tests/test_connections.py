"""The Kite, CAMS and INDmoney connections of each portfolio (migrations 0057, 0058 and 0061): who can read what."""

from __future__ import annotations

from collections.abc import Iterator
from hashlib import sha256
from typing import Any
from uuid import uuid4

import pytest

from lib.supabase_rest import SupabaseRest

from .conftest import AuthUser

API_SECRET = "pytestApiSecret"
PDF_PASSWORD = "pytest pdf!"
APP_PASSWORD = "pytestapppassword"
PAN = "ABCDE1234F"
NOWHERE = "00000000-0000-4000-8000-000000000000"
# Every call also needs `p_portfolio`.
KITE = {"p_api_key": "pytestKey", "p_api_secret": API_SECRET}
CAMS = {
    "p_email": "pytest@example.com", "p_gmail_email": None,
    "p_confirmation_text": "Sent to {email}. Ref {reference}.", "p_pan": PAN,
    "p_pdf_password": PDF_PASSWORD, "p_gmail_app_password": APP_PASSWORD,
}
CALLS: list[tuple[str, dict[str, Any]]] = [
    ("save_kite_account", {"p_portfolio": NOWHERE, **KITE}),
    ("save_cams_investor", {"p_portfolio": NOWHERE, **CAMS}),
    ("cams_job_settings", {}),
    ("kite_session_checksum", {"p_portfolio": NOWHERE, "p_request_token": "tok"}),
    ("store_connection_secret", {"p_id": None, "p_value": "x"}),
    ("require_cams_portfolio", {"p_owner": NOWHERE, "p_portfolio": NOWHERE}),
]


def add_portfolio(anon: SupabaseRest, user: AuthUser, name: str) -> Iterator[str]:
    response = anon.insert("portfolios", {"name": name}, token=user.token)
    assert response.status_code == 201, response.text
    id_ = response.json()[0]["id"]
    try:
        yield id_
    finally:
        # Its connections go with it.
        anon.delete("portfolios", id=f"eq.{id_}", token=user.token).raise_for_status()


@pytest.fixture
def portfolio(anon: SupabaseRest, user_a: AuthUser) -> Iterator[str]:
    yield from add_portfolio(anon, user_a, "pytest-connections")


@pytest.fixture
def other_portfolio(anon: SupabaseRest, user_a: AuthUser) -> Iterator[str]:
    yield from add_portfolio(anon, user_a, "pytest-connections-2")


def save(anon: SupabaseRest, user: AuthUser, portfolio: str, fn: str, args: dict[str, Any], **changes: Any) -> str:
    response = anon.rpc(fn, {"p_portfolio": portfolio, **args, **changes}, token=user.token)
    assert response.status_code == 200, response.text
    return response.json()


def refused(anon: SupabaseRest, user: AuthUser, portfolio: str, fn: str, args: dict[str, Any], **changes: Any) -> str:
    response = anon.rpc(fn, {"p_portfolio": portfolio, **args, **changes}, token=user.token)
    assert response.status_code in (400, 403), response.text
    return response.json()["message"]


def job_rows(service: SupabaseRest, user: AuthUser) -> list[dict[str, Any]]:
    response = service.rpc("cams_job_settings", {})
    response.raise_for_status()
    return [row for row in response.json() if row["owner_id"] == user.id]


def checksum(anon: SupabaseRest, user: AuthUser, portfolio: str) -> Any:
    args = {"p_portfolio": portfolio, "p_request_token": "tok1"}
    return anon.rpc("kite_session_checksum", args, token=user.token)


@pytest.mark.parametrize(("fn", "args"), CALLS)
def test_anonymous_callers_get_nothing(anon: SupabaseRest, fn: str, args: dict[str, Any]) -> None:
    assert anon.rpc(fn, args).status_code in (401, 403, 404)


def test_a_signed_in_user_cannot_reach_the_passwords(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, portfolio: str,
) -> None:
    save(anon, user_a, portfolio, "save_cams_investor", CAMS)
    save(anon, user_a, portfolio, "save_kite_account", KITE)
    for fn, args in CALLS:
        if fn in ("cams_job_settings", "store_connection_secret", "require_cams_portfolio"):
            assert anon.rpc(fn, args, token=user_a.token).status_code == 403
    for table in ("kite_accounts", "cams_investors"):
        text = anon.select(table, token=user_a.token).text
        assert "pytest" in text
        for secret in (API_SECRET, PDF_PASSWORD, APP_PASSWORD, PAN):
            assert secret not in text
    # The Vault schema is not part of the API, even for the service role.
    for client in (anon, service):
        for relation in ("secrets", "decrypted_secrets"):
            assert client.select(relation, token=user_a.token if client is anon else None).status_code == 404


def test_rows_change_only_through_the_functions(anon: SupabaseRest, user_a: AuthUser, portfolio: str) -> None:
    id_ = save(anon, user_a, portfolio, "save_kite_account", KITE)
    values = {"portfolio_id": portfolio, "api_key": "x", "api_secret_id": str(uuid4())}
    assert anon.insert("kite_accounts", values, token=user_a.token).status_code == 403
    update = anon.update("kite_accounts", {"api_secret_id": str(uuid4())}, id=f"eq.{id_}", token=user_a.token)
    assert update.status_code == 403


def test_kite_signs_without_revealing_the_secret(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser, portfolio: str, other_portfolio: str,
) -> None:
    id_ = save(anon, user_a, portfolio, "save_kite_account", KITE)
    signed = sha256(f"pytestKeytok1{API_SECRET}".encode()).hexdigest()
    assert checksum(anon, user_a, portfolio).json() == signed
    assert checksum(anon, user_a, other_portfolio).status_code == 400
    assert checksum(anon, user_b, portfolio).status_code == 400

    # An empty secret keeps the saved one; a new key needs its own secret.
    assert save(anon, user_a, portfolio, "save_kite_account", KITE, p_api_secret=None) == id_
    assert checksum(anon, user_a, portfolio).json() == signed
    new_key = {**KITE, "p_api_key": "otherKey"}
    assert "API secret" in refused(anon, user_a, portfolio, "save_kite_account", new_key, p_api_secret="")
    assert save(anon, user_a, portfolio, "save_kite_account", new_key, p_api_secret="newSecret") == id_
    assert checksum(anon, user_a, portfolio).json() == sha256(b"otherKeytok1newSecret").hexdigest()


def test_each_portfolio_has_its_own_connections(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, user_b: AuthUser,
    portfolio: str, other_portfolio: str,
) -> None:
    for fn, args in (("save_kite_account", KITE), ("save_cams_investor", CAMS)):
        save(anon, user_a, portfolio, fn, args)
        save(anon, user_a, other_portfolio, fn, args)
        assert "your portfolios" in refused(anon, user_b, portfolio, fn, args)
        assert "your portfolios" in refused(anon, user_a, NOWHERE, fn, args)
    for table in ("kite_accounts", "cams_investors"):
        rows = anon.select(table, token=user_a.token).json()
        assert {row["portfolio_id"] for row in rows} == {portfolio, other_portfolio}
        assert len(rows) == 2

    # The job skips a portfolio that is no longer active, whose connection stays saved.
    assert [row["portfolio_id"] for row in job_rows(service, user_a)] == [portfolio, other_portfolio]
    anon.update("portfolios", {"is_active": False}, id=f"eq.{portfolio}", token=user_a.token).raise_for_status()
    assert [row["portfolio_id"] for row in job_rows(service, user_a)] == [other_portfolio]


def test_only_the_job_reads_cams_settings(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, portfolio: str,
) -> None:
    id_ = save(anon, user_a, portfolio, "save_cams_investor", CAMS)
    row = job_rows(service, user_a)[0]
    assert (row["pan"], row["pdf_password"], row["gmail_app_password"]) == (PAN, PDF_PASSWORD, APP_PASSWORD)
    assert id_ == save(
        anon, user_a, portfolio, "save_cams_investor", CAMS, p_gmail_email="box@example.com",
        p_pan=None, p_pdf_password="", p_gmail_app_password="replaced")
    row = job_rows(service, user_a)[0]
    assert (row["pan"], row["pdf_password"], row["gmail_app_password"]) == (PAN, PDF_PASSWORD, "replaced")
    assert (row["portfolio_id"], row["gmail_email"]) == (portfolio, "box@example.com")


def test_cams_details_are_checked(
    anon: SupabaseRest, user_a: AuthUser, portfolio: str, other_portfolio: str,
) -> None:
    for changes, message in (
        ({"p_pdf_password": None}, "PDF password"), ({"p_pan": "abc"}, "valid PAN"),
        ({"p_pdf_password": "two\nlines"}, "not allowed"),
    ):
        assert message in refused(anon, user_a, portfolio, "save_cams_investor", CAMS, **changes)
    save(anon, user_a, portfolio, "save_cams_investor", CAMS)
    assert "need a PAN" in refused(
        anon, user_a, other_portfolio, "save_cams_investor", CAMS, p_pan=None, p_email="PYTEST@example.com")
    save(anon, user_a, other_portfolio, "save_cams_investor", CAMS, p_pan="FGHIJ5678K")


@pytest.mark.parametrize("deleted", ["connections", "portfolio"])
def test_deleting_a_connection_ends_its_access(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, user_b: AuthUser, deleted: str,
) -> None:
    portfolio = anon.insert("portfolios", {"name": "pytest-gone"}, token=user_a.token).json()[0]["id"]
    try:
        kite = save(anon, user_a, portfolio, "save_kite_account", KITE)
        save(anon, user_a, portfolio, "save_cams_investor", CAMS)
        anon.delete("kite_accounts", id=f"eq.{kite}", token=user_b.token)
        assert checksum(anon, user_a, portfolio).status_code == 200
        if deleted == "connections":
            for table in ("kite_accounts", "cams_investors"):
                anon.delete(table, portfolio_id=f"eq.{portfolio}", token=user_a.token).raise_for_status()
        else:
            anon.delete("portfolios", id=f"eq.{portfolio}", token=user_a.token).raise_for_status()
        assert checksum(anon, user_a, portfolio).status_code == 400
        assert job_rows(service, user_a) == []
    finally:
        anon.delete("portfolios", id=f"eq.{portfolio}", token=user_a.token).raise_for_status()


def test_an_indmoney_client_id_belongs_to_one_portfolio_of_its_owner(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser, portfolio: str,
) -> None:
    values = {"portfolio_id": portfolio, "client_id": "pytest-client"}
    assert anon.insert("indmoney_accounts", values).status_code == 401
    assert not anon.insert("indmoney_accounts", values, token=user_b.token).ok
    assert anon.insert("indmoney_accounts", values, token=user_a.token).status_code == 201
    assert anon.insert("indmoney_accounts", values, token=user_a.token).status_code == 409
    assert anon.select("indmoney_accounts", token=user_b.token).json() == []
    for bad in ("", "two words", "line\nbreak", "x" * 129):
        changed = anon.update(
            "indmoney_accounts", {"client_id": bad}, portfolio_id=f"eq.{portfolio}", token=user_a.token)
        assert changed.status_code == 400, bad
