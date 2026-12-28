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


def add_policy(anon: SupabaseRest, user: AuthUser, portfolio: str, **overrides: Any) -> str:
    resp = insert(anon, user, policy(portfolio, **overrides))
    assert resp.status_code == 201, resp.text
    return str(resp.json()[0]["id"])


def dates(anon: SupabaseRest, user: AuthUser, policy_id: str) -> dict[str, Any]:
    rows = anon.select("insurance_policies", token=user.token,
                       select="next_due_date,end_date", id=f"eq.{policy_id}").json()
    return dict(rows[0])


def payments(anon: SupabaseRest, user: AuthUser, policy_id: str) -> list[dict[str, Any]]:
    return list(anon.select("insurance_payments", token=user.token,
                            select="id,paid_on,amount,due_date",
                            policy_id=f"eq.{policy_id}").json())


def pay(policy_id: str, **overrides: Any) -> dict[str, Any]:
    return {"p_policy": policy_id, "p_due": "2027-04-05", "p_paid_on": "2027-04-01",
            "p_amount": 12500.5, "p_next_due": "2028-04-05", "p_end": "2050-04-05", **overrides}


def test_paying_records_the_payment_moves_the_dates_and_can_be_undone(
    anon: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    pid = add_policy(anon, user_a, portfolio, end_date="2050-04-05")
    paid = anon.rpc("pay_insurance_premium", pay(pid), token=user_a.token)
    assert paid.status_code == 200, paid.text
    assert dates(anon, user_a, pid) == {"next_due_date": "2028-04-05", "end_date": "2050-04-05"}
    assert payments(anon, user_a, pid) == [
        {"id": paid.json(), "paid_on": "2027-04-01", "amount": 12500.5, "due_date": "2027-04-05"}]

    # The same premium cannot be paid twice.
    assert anon.rpc("pay_insurance_premium", pay(pid), token=user_a.token).status_code == 400
    assert len(payments(anon, user_a, pid)) == 1

    undo = {"p_payment": paid.json(), "p_end": "2050-04-05"}
    assert anon.rpc("undo_insurance_premium", undo, token=user_a.token).status_code == 204
    assert dates(anon, user_a, pid) == {"next_due_date": "2027-04-05", "end_date": "2050-04-05"}
    assert payments(anon, user_a, pid) == []
    assert anon.rpc("undo_insurance_premium", undo, token=user_a.token).status_code == 400


def test_a_refused_payment_leaves_the_dates_alone(
    anon: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    pid = add_policy(anon, user_a, portfolio)
    before = dates(anon, user_a, pid)
    assert anon.rpc("pay_insurance_premium", pay(pid, p_amount=0),
                    token=user_a.token).status_code == 400
    assert dates(anon, user_a, pid) == before


def test_another_user_cannot_pay_undo_or_attach_a_payment(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser, portfolio: str
) -> None:
    pid = add_policy(anon, user_a, portfolio)
    assert anon.rpc("pay_insurance_premium", pay(pid), token=user_b.token).status_code == 400
    row = {"policy_id": pid, "paid_on": "2027-04-01", "amount": 100}
    assert anon.insert("insurance_payments", row, token=user_b.token).status_code == 409
    mine = anon.rpc("pay_insurance_premium", pay(pid), token=user_a.token).json()
    assert anon.rpc("undo_insurance_premium", {"p_payment": mine},
                    token=user_b.token).status_code == 400
    assert anon.rpc("pay_insurance_premium", pay(pid)).status_code in (401, 404)
    assert len(payments(anon, user_a, pid)) == 1


def test_a_premium_date_has_one_payment_but_typed_ones_may_repeat(
    anon: SupabaseRest, user_a: AuthUser, portfolio: str
) -> None:
    pid = add_policy(anon, user_a, portfolio)
    dated = {"policy_id": pid, "paid_on": "2026-04-05", "amount": 100, "due_date": "2026-04-05"}
    typed = {"policy_id": pid, "paid_on": "2026-04-05", "amount": 100}
    codes = [anon.insert("insurance_payments", row, token=user_a.token).status_code
             for row in (dated, dated, typed, typed)]
    assert codes == [201, 409, 201, 201]
