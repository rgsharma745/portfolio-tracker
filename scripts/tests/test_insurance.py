"""insurance_policies constraints: the database refuses a policy that contradicts itself."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest

from lib.supabase_rest import SupabaseRest

from .conftest import AuthUser


@pytest.fixture
def portfolio(anon: SupabaseRest, user_a: AuthUser) -> Iterator[str]:
    resp = anon.insert("portfolios", {"name": "pytest-insurance"}, token=user_a.token)
    assert resp.status_code == 201, resp.text
    pid = resp.json()[0]["id"]
    yield pid
    # Cascades to insurance_policies.
    anon.delete("portfolios", token=user_a.token, id=f"eq.{pid}")


def policy(portfolio: str, **overrides: Any) -> dict[str, Any]:
    return {
        "portfolio_id": portfolio, "policy_type": "term", "insurer": "Sample Life",
        "cover_amount": 10000000, "premium": 12000, "start_date": "2026-04-05",
        "next_due_date": "2027-04-05", **overrides,
    }


def insert(anon: SupabaseRest, user: AuthUser, row: dict[str, Any]) -> Any:
    return anon.insert("insurance_policies", row, token=user.token)


def test_a_policy_is_accepted_and_paid_yearly_by_default(
    anon: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    resp = insert(anon, user_a, policy(portfolio))
    assert resp.status_code == 201, resp.text
    assert resp.json()[0]["premium_frequency"] == "yearly"


@pytest.mark.parametrize("overrides", [
    pytest.param({"policy_type": "savings", "maturity_amount": 1500000}, id="savings-maturity"),
    pytest.param({"policy_type": "vehicle", "cover_amount": None}, id="vehicle-without-cover"),
    pytest.param({"premium_frequency": "one_time", "next_due_date": None}, id="one-time"),
    pytest.param({"next_due_date": None, "last_premium_date": "2036-04-05"}, id="all-paid"),
    pytest.param({"last_premium_date": "2027-04-05"}, id="last-premium-is-next"),
])
def test_valid_policies_are_accepted(
    anon: SupabaseRest, user_a: AuthUser, portfolio: str, overrides: dict[str, Any]
) -> None:
    resp = insert(anon, user_a, policy(portfolio, **overrides))
    assert resp.status_code == 201, resp.text


@pytest.mark.parametrize("overrides", [
    pytest.param({"policy_type": "pet"}, id="unknown-type"),
    pytest.param({"insurer": "   "}, id="blank-insurer"),
    pytest.param({"insurer": "x" * 61}, id="long-insurer"),
    pytest.param({"plan_name": " "}, id="blank-plan"),
    pytest.param({"cover_amount": None}, id="term-without-cover"),
    pytest.param({"cover_amount": 0}, id="zero-cover"),
    pytest.param({"premium": 0}, id="zero-premium"),
    pytest.param({"premium_frequency": "weekly"}, id="unknown-frequency"),
    pytest.param({"premium_frequency": "one_time"}, id="one-time-with-due-date"),
    pytest.param({"start_date": None}, id="no-start"),
    pytest.param({"next_due_date": "2026-04-04"}, id="due-before-start"),
    pytest.param({"last_premium_date": "2027-04-04"}, id="due-after-last-premium"),
    pytest.param({"end_date": "2026-04-05"}, id="ends-on-start"),
    pytest.param({"maturity_amount": 100}, id="term-with-maturity"),
    pytest.param({"notes": "x" * 501}, id="long-notes"),
])
def test_contradictory_policies_are_refused(
    anon: SupabaseRest, user_a: AuthUser, portfolio: str, overrides: dict[str, Any]
) -> None:
    assert insert(anon, user_a, policy(portfolio, **overrides)).status_code == 400
