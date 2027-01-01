"""Expense tables: links stay within one owner, months are added once, and deletes keep the ledger."""

from __future__ import annotations

import secrets
import uuid
from collections.abc import Iterator
from typing import Any

import pytest

from lib.supabase_rest import SupabaseRest

from .conftest import AuthUser

TABLES = ("expense_entries", "recurring_expenses", "expense_budgets")


def add(anon: SupabaseRest, user: AuthUser, table: str, row: dict[str, Any]) -> dict[str, Any]:
    resp = anon.insert(table, row, token=user.token)
    assert resp.status_code == 201, resp.text
    return dict(resp.json()[0])


@pytest.fixture
def base(anon: SupabaseRest, user_a: AuthUser) -> Iterator[dict[str, str]]:
    """A portfolio, a category and a card of user A."""
    portfolio = add(anon, user_a, "portfolios", {"name": "pytest-expenses"})["id"]
    category = add(anon, user_a, "expense_categories", {"name": "pytest-Rent"})["id"]
    card = add(anon, user_a, "credit_cards", {"portfolio_id": portfolio, "name": "pytest-exp-card"})["id"]
    yield {"portfolio_id": portfolio, "category_id": category, "card": card}
    anon.delete("portfolios", token=user_a.token, id=f"eq.{portfolio}").raise_for_status()
    anon.delete("expense_categories", token=user_a.token, id=f"eq.{category}").raise_for_status()


def link(base: dict[str, str]) -> dict[str, str]:
    return {"portfolio_id": base["portfolio_id"], "category_id": base["category_id"]}


def entry(base: dict[str, str], **overrides: Any) -> dict[str, Any]:
    return {**link(base), "spent_on": "2027-01-05", "amount": 100, "paid_by": "upi", **overrides}


def recurring(base: dict[str, str], **overrides: Any) -> dict[str, Any]:
    return {**link(base), "amount": 100, "day_of_month": 31, "start_month": "2027-01-01", **overrides}


def rows(anon: SupabaseRest, user: AuthUser, table: str, **query: str) -> list[dict[str, Any]]:
    return list(anon.select(table, token=user.token, **query).json())


@pytest.mark.parametrize("overrides", [
    pytest.param({"amount": 0}, id="zero"),
    pytest.param({"amount": -5}, id="negative"),
    pytest.param({"paid_by": "cheque"}, id="unknown-method"),
    pytest.param({"note": "  "}, id="blank-note"),
    pytest.param({"recurring_month": "2027-01-02"}, id="mid-month"),
])
def test_invalid_entries_are_refused(
    anon: SupabaseRest, user_a: AuthUser, base: dict[str, str], overrides: dict[str, Any]
) -> None:
    assert anon.insert("expense_entries", entry(base, **overrides), token=user_a.token).status_code == 400


def test_a_debit_card_is_a_way_of_paying(
    anon: SupabaseRest, user_a: AuthUser, base: dict[str, str]
) -> None:
    for table, make in (("expense_entries", entry), ("recurring_expenses", recurring)):
        assert add(anon, user_a, table, make(base, paid_by="debit"))["paid_by"] == "debit"


@pytest.mark.parametrize("paid_by", ["upi", "debit", None])
def test_a_card_needs_paid_by_card(
    anon: SupabaseRest, user_a: AuthUser, base: dict[str, str], paid_by: str | None
) -> None:
    for table, make in (("expense_entries", entry), ("recurring_expenses", recurring)):
        row = make(base, paid_by=paid_by, card_id=base["card"])
        assert anon.insert(table, row, token=user_a.token).status_code == 400


@pytest.mark.parametrize("overrides", [
    pytest.param({"day_of_month": 32}, id="day-32"),
    pytest.param({"start_month": "2027-01-15"}, id="start-mid-month"),
    pytest.param({"end_month": "2026-12-01"}, id="ends-before-start"),
])
def test_invalid_recurring_items_are_refused(
    anon: SupabaseRest, user_a: AuthUser, base: dict[str, str], overrides: dict[str, Any]
) -> None:
    resp = anon.insert("recurring_expenses", recurring(base, **overrides), token=user_a.token)
    assert resp.status_code == 400


def test_category_names_are_unique_per_kind_ignoring_case(
    anon: SupabaseRest, user_a: AuthUser, base: dict[str, str]
) -> None:
    same = {"name": " PYTEST-rent "}
    assert anon.insert("expense_categories", same, token=user_a.token).status_code == 409
    income = add(anon, user_a, "expense_categories", {**same, "kind": "income"})
    anon.delete("expense_categories", token=user_a.token, id=f"eq.{income['id']}").raise_for_status()


def test_a_recurring_item_is_added_once_a_month(
    anon: SupabaseRest, user_a: AuthUser, base: dict[str, str]
) -> None:
    item = add(anon, user_a, "recurring_expenses", recurring(base))["id"]
    january = entry(base, recurring_id=item, recurring_month="2027-01-01")
    february = entry(base, recurring_id=item, recurring_month="2027-02-01")
    codes = [anon.insert("expense_entries", row, token=user_a.token).status_code
             for row in (january, january, february)]
    assert codes == [201, 409, 201]
    undated = entry(base, recurring_id=item)
    assert anon.insert("expense_entries", undated, token=user_a.token).status_code == 400


def test_a_budget_has_one_amount_per_month_and_can_end(
    anon: SupabaseRest, user_a: AuthUser, base: dict[str, str]
) -> None:
    january = {**link(base), "from_month": "2027-01-01", "amount": 5000}
    ended = {**link(base), "from_month": "2027-03-01", "amount": None}
    codes = [anon.insert("expense_budgets", row, token=user_a.token).status_code
             for row in (january, january, ended, {**january, "from_month": "2027-02-02"})]
    assert codes == [201, 409, 201, 400]


def test_another_user_cannot_link_to_these_rows(
    anon: SupabaseRest, user_a: AuthUser, user_b: AuthUser, base: dict[str, str]
) -> None:
    theirs = {
        "portfolio_id": add(anon, user_b, "portfolios", {"name": "pytest-expenses-b"})["id"],
        "category_id": add(anon, user_b, "expense_categories", {"name": "pytest-b"})["id"],
    }
    item = add(anon, user_a, "recurring_expenses", recurring(base))["id"]
    extra = {
        "expense_entries": {"spent_on": "2027-01-05", "amount": 1},
        "recurring_expenses": {"amount": 1, "day_of_month": 1, "start_month": "2027-01-01"},
        "expense_budgets": {"from_month": "2027-01-01", "amount": 1},
    }
    try:
        for table in TABLES:
            for column in ("portfolio_id", "category_id"):
                row = {**theirs, column: base[column], **extra[table]}
                assert anon.insert(table, row, token=user_b.token).status_code == 409, (table, column)
        own = {**theirs, **extra["expense_entries"]}
        on_card = {**own, "paid_by": "card", "card_id": base["card"]}
        from_item = {**own, "recurring_id": item, "recurring_month": "2027-01-01"}
        for row in (on_card, from_item):
            assert anon.insert("expense_entries", row, token=user_b.token).status_code == 409
    finally:
        anon.delete("portfolios", token=user_b.token, id=f"eq.{theirs['portfolio_id']}")
        anon.delete("expense_categories", token=user_b.token, id=f"eq.{theirs['category_id']}")


def test_deleting_a_card_or_recurring_item_keeps_the_entry(
    anon: SupabaseRest, user_a: AuthUser, base: dict[str, str]
) -> None:
    on_card = {"paid_by": "card", "card_id": base["card"]}
    item = add(anon, user_a, "recurring_expenses", recurring(base, **on_card))["id"]
    saved = add(anon, user_a, "expense_entries", entry(
        base, **on_card, recurring_id=item, recurring_month="2027-01-01"))["id"]
    anon.delete("credit_cards", token=user_a.token, id=f"eq.{base['card']}").raise_for_status()
    assert rows(anon, user_a, "recurring_expenses", id=f"eq.{item}")[0]["card_id"] is None
    anon.delete("recurring_expenses", token=user_a.token, id=f"eq.{item}").raise_for_status()
    kept = rows(anon, user_a, "expense_entries", id=f"eq.{saved}")[0]
    assert (kept["paid_by"], kept["card_id"], kept["recurring_id"]) == ("card", None, None)


def test_a_used_category_cannot_be_deleted_but_a_portfolio_takes_its_rows(
    anon: SupabaseRest, user_a: AuthUser, base: dict[str, str]
) -> None:
    other = add(anon, user_a, "portfolios", {"name": "pytest-expenses-2"})["id"]
    mine = {**base, "portfolio_id": other}
    card = add(anon, user_a, "credit_cards", {"portfolio_id": other, "name": "pytest-exp-2"})["id"]
    item = add(anon, user_a, "recurring_expenses", recurring(mine, paid_by="card", card_id=card))["id"]
    add(anon, user_a, "expense_entries", entry(
        mine, paid_by="card", card_id=card, recurring_id=item, recurring_month="2027-01-01"))
    add(anon, user_a, "expense_budgets", {**link(mine), "from_month": "2027-01-01", "amount": 1})
    category = {"id": f"eq.{base['category_id']}"}
    assert anon.delete("expense_categories", token=user_a.token, **category).status_code == 409
    anon.delete("portfolios", token=user_a.token, id=f"eq.{other}").raise_for_status()
    for table in TABLES:
        assert rows(anon, user_a, table, portfolio_id=f"eq.{other}") == []


def test_deleting_the_user_removes_everything(service: SupabaseRest) -> None:
    user = service.admin_create_user(
        f"pytest-{uuid.uuid4().hex[:12]}@example.com", secrets.token_urlsafe(24))
    owner = {"owner_id": user}
    portfolio = service.insert("portfolios", {**owner, "name": "gone"}).json()[0]["id"]
    category = service.insert("expense_categories", {**owner, "name": "gone"}).json()[0]["id"]
    row = {**owner, "portfolio_id": portfolio, "category_id": category,
           "spent_on": "2027-01-05", "amount": 1}
    assert service.insert("expense_entries", row).status_code == 201
    service.admin_delete_user(user)
    assert service.select("expense_categories", id=f"eq.{category}").json() == []
    assert service.select("expense_entries", category_id=f"eq.{category}").json() == []
