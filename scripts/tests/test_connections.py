"""Kite accounts and CAMS investors saved in the app (migration 0057): who can read what."""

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
KITE = {"p_id": None, "p_account": "a1", "p_label": "Sample", "p_api_key": "pytestKey", "p_api_secret": API_SECRET}
CAMS = {
    "p_id": None, "p_investor": "a1", "p_label": "Sample", "p_email": "pytest@example.com", "p_gmail_email": None,
    "p_portfolio": None, "p_confirmation_text": "Sent to {email}. Ref {reference}.", "p_pan": PAN,
    "p_pdf_password": PDF_PASSWORD, "p_gmail_app_password": APP_PASSWORD,
}
CALLS: list[tuple[str, dict[str, Any]]] = [
    ("save_kite_account", KITE), ("save_cams_investor", CAMS), ("cams_job_settings", {}),
    ("kite_session_checksum", {"p_account": "a1", "p_request_token": "tok"}),
    ("store_connection_secret", {"p_id": None, "p_value": "x"}),
]


@pytest.fixture(autouse=True)
def cleanup(anon: SupabaseRest, user_a: AuthUser) -> Iterator[None]:
    yield
    for table in ("kite_accounts", "cams_investors"):
        anon.delete(table, id="not.is.null", token=user_a.token).raise_for_status()


def save(anon: SupabaseRest, user: AuthUser, fn: str, args: dict[str, Any], **changes: Any) -> str:
    response = anon.rpc(fn, {**args, **changes}, token=user.token)
    assert response.status_code == 200, response.text
    return response.json()


def refused(anon: SupabaseRest, user: AuthUser, fn: str, args: dict[str, Any], **changes: Any) -> str:
    response = anon.rpc(fn, {**args, **changes}, token=user.token)
    assert response.status_code in (400, 403), response.text
    return response.json()["message"]


def job_rows(service: SupabaseRest, user: AuthUser) -> list[dict[str, Any]]:
    response = service.rpc("cams_job_settings", {})
    response.raise_for_status()
    return [row for row in response.json() if row["owner_id"] == user.id]


def checksum(anon: SupabaseRest, user: AuthUser, account: str = "a1") -> Any:
    return anon.rpc("kite_session_checksum", {"p_account": account, "p_request_token": "tok1"}, token=user.token)


@pytest.mark.parametrize(("fn", "args"), CALLS)
def test_anonymous_callers_get_nothing(anon: SupabaseRest, fn: str, args: dict[str, Any]) -> None:
    assert anon.rpc(fn, args).status_code in (401, 403, 404)


def test_a_signed_in_user_cannot_reach_the_passwords(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser,
) -> None:
    save(anon, user_a, "save_cams_investor", CAMS)
    save(anon, user_a, "save_kite_account", KITE)
    for fn, args in (("cams_job_settings", {}), ("store_connection_secret", {"p_id": None, "p_value": "x"})):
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


def test_rows_change_only_through_the_functions(anon: SupabaseRest, user_a: AuthUser) -> None:
    id_ = save(anon, user_a, "save_kite_account", KITE)
    values = {"account": "x", "label": "x", "api_key": "x", "api_secret_id": str(uuid4())}
    assert anon.insert("kite_accounts", values, token=user_a.token).status_code == 403
    update = anon.update("kite_accounts", {"api_secret_id": str(uuid4())}, id=f"eq.{id_}", token=user_a.token)
    assert update.status_code == 403


def test_kite_signs_without_revealing_the_secret(anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser) -> None:
    id_ = save(anon, user_a, "save_kite_account", KITE)
    assert checksum(anon, user_a).json() == sha256(f"pytestKeytok1{API_SECRET}".encode()).hexdigest()
    assert checksum(anon, user_b).status_code == 400

    # An empty secret keeps the saved one; a new key needs its own secret.
    save(anon, user_a, "save_kite_account", KITE, p_id=id_, p_label="Renamed", p_api_secret=None)
    assert checksum(anon, user_a).json() == sha256(f"pytestKeytok1{API_SECRET}".encode()).hexdigest()
    assert "API secret" in refused(
        anon, user_a, "save_kite_account", KITE, p_id=id_, p_api_key="otherKey", p_api_secret="")
    save(anon, user_a, "save_kite_account", KITE, p_id=id_, p_api_key="otherKey", p_api_secret="newSecret")
    assert checksum(anon, user_a).json() == sha256(b"otherKeytok1newSecret").hexdigest()
    assert "deleted" in refused(anon, user_b, "save_kite_account", KITE, p_id=id_)


def test_an_id_is_used_once(anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser) -> None:
    save(anon, user_a, "save_kite_account", KITE)
    assert anon.rpc("save_kite_account", KITE, token=user_a.token).status_code == 409
    other = save(anon, user_b, "save_kite_account", KITE)
    anon.delete("kite_accounts", id=f"eq.{other}", token=user_b.token).raise_for_status()


def test_only_the_job_reads_cams_settings(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser,
) -> None:
    id_ = save(anon, user_a, "save_cams_investor", CAMS)
    row = job_rows(service, user_a)[0]
    assert (row["pan"], row["pdf_password"], row["gmail_app_password"]) == (PAN, PDF_PASSWORD, APP_PASSWORD)
    save(anon, user_a, "save_cams_investor", CAMS, p_id=id_, p_label="Renamed", p_gmail_email="box@example.com",
         p_pan=None, p_pdf_password="", p_gmail_app_password="replaced")
    row = job_rows(service, user_a)[0]
    assert (row["pan"], row["pdf_password"], row["gmail_app_password"]) == (PAN, PDF_PASSWORD, "replaced")
    assert row["gmail_email"] == "box@example.com"


def test_cams_details_are_checked(anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser) -> None:
    portfolio = anon.insert("portfolios", {"name": "pytest-Conn"}, token=user_b.token).json()[0]["id"]
    try:
        for changes, message in (
            ({"p_pdf_password": None}, "PDF password"), ({"p_pan": "abc"}, "valid PAN"),
            ({"p_pdf_password": "two\nlines"}, "not allowed"), ({"p_portfolio": portfolio}, "your portfolios"),
        ):
            assert message in refused(anon, user_a, "save_cams_investor", CAMS, **changes)
    finally:
        anon.delete("portfolios", id=f"eq.{portfolio}", token=user_b.token).raise_for_status()
    save(anon, user_a, "save_cams_investor", CAMS)
    assert "need a PAN" in refused(
        anon, user_a, "save_cams_investor", CAMS, p_investor="a2", p_pan=None, p_email="PYTEST@example.com")
    save(anon, user_a, "save_cams_investor", CAMS, p_investor="a2", p_pan="FGHIJ5678K")


def test_deleting_a_connection_ends_its_access(
    anon: SupabaseRest, service: SupabaseRest, user_a: AuthUser, user_b: AuthUser,
) -> None:
    kite = save(anon, user_a, "save_kite_account", KITE)
    save(anon, user_a, "save_cams_investor", CAMS)
    anon.delete("kite_accounts", id=f"eq.{kite}", token=user_b.token)
    assert checksum(anon, user_a).status_code == 200
    for table in ("kite_accounts", "cams_investors"):
        anon.delete(table, id="not.is.null", token=user_a.token).raise_for_status()
    assert checksum(anon, user_a).status_code == 400
    assert job_rows(service, user_a) == []
