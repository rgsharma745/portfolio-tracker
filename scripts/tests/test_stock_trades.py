"""stock_trades constraints: the database refuses rows a trade could not be."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest

from lib.supabase_rest import SupabaseRest

from .conftest import AuthUser


@pytest.fixture
def portfolio(anon: SupabaseRest, user_a: AuthUser) -> Iterator[str]:
    resp = anon.insert("portfolios", {"name": "pytest-stock-trades"}, token=user_a.token)
    assert resp.status_code == 201, resp.text
    pid = resp.json()[0]["id"]
    yield pid
    anon.delete("portfolios", token=user_a.token, id=f"eq.{pid}")  # cascades to trades


def trade(portfolio: str, **overrides: Any) -> dict[str, Any]:
    return {
        "portfolio_id": portfolio, "symbol": "SAMPLEIN", "entry_date": "2024-10-03",
        "side": "buy", "quantity": 10, "price": 529.45, **overrides,
    }


def test_trades_are_accepted(anon: SupabaseRest, user_a: AuthUser, portfolio: str) -> None:
    rows = [
        trade(portfolio),
        trade(portfolio),  # an order filled in two equal parts
        trade(portfolio, side="sell", quantity=0.5),
        trade(portfolio, price=0),  # bonus shares
        trade(portfolio, symbol="S&MPL-BE"),
        trade(portfolio, instrument_id="a1b2c3d4e5", trade_id="1000001",
              order_id="1000000000000000001", external_trade_type="primary"),
    ]
    for row in rows:
        resp = anon.insert("stock_trades", row, token=user_a.token)
        assert resp.status_code == 201, resp.text


@pytest.mark.parametrize("bad", [
    pytest.param({"side": "sell", "price": 0}, id="free-sale"),
    pytest.param({"price": -1}, id="negative-price"),
    pytest.param({"quantity": 0}, id="zero-quantity"),
    pytest.param({"side": "hold"}, id="unknown-side"),
    pytest.param({"symbol": "samplein"}, id="lowercase-symbol"),
    pytest.param({"symbol": ""}, id="no-symbol"),
    pytest.param({"entry_date": None}, id="no-date"),
    pytest.param({"order_id": ""}, id="empty-order-id"),
    pytest.param({"trade_id": "1" * 65}, id="long-trade-id"),
])
def test_impossible_trades_are_refused(
    anon: SupabaseRest, user_a: AuthUser, portfolio: str, bad: dict[str, Any]
) -> None:
    assert anon.insert("stock_trades", trade(portfolio, **bad), token=user_a.token).status_code == 400


def test_one_bad_row_saves_none(anon: SupabaseRest, user_a: AuthUser, portfolio: str) -> None:
    rows = [trade(portfolio), trade(portfolio, quantity=0)]
    resp = anon.request("POST", "/rest/v1/stock_trades", json=rows, token=user_a.token)
    assert resp.status_code == 400
    saved = anon.select("stock_trades", token=user_a.token, portfolio_id=f"eq.{portfolio}")
    assert saved.json() == []


def test_another_login_cannot_add_to_the_portfolio(
    anon: SupabaseRest, user_b: AuthUser, portfolio: str
) -> None:
    assert anon.insert("stock_trades", trade(portfolio), token=user_b.token).status_code in (403, 409)


def test_symbol_map_keeps_one_target_per_trade_symbol(anon: SupabaseRest, user_a: AuthUser) -> None:
    def add(trade_symbol: str, holding_symbol: str) -> int:
        row = {"trade_symbol": trade_symbol, "holding_symbol": holding_symbol}
        return anon.insert("stock_symbol_map", row, token=user_a.token).status_code

    try:
        assert add("PYOLD", "PYNEW") == 201
        assert add("PYOLDER", "PYNEW") == 201  # two old names of one stock
        assert add("PYOLD", "PYOTHER") == 409
        assert add("PYSAME", "PYSAME") == 400
        assert add("pylower", "PYNEW") == 400
        assert add("PYEMPTY", "") == 400
    finally:
        mine = {"trade_symbol": "like.PY*"}
        anon.delete("stock_symbol_map", token=user_a.token, **mine)
