"""The snapshot formulas match the app's: both check the same shared fixture."""

from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path

import pytest

from lib.calc import MarketData, espp_invested, snapshot_values

FIXTURE = (
    Path(__file__).resolve().parents[2] / "web/src/app/core/calc/fixtures/snapshot-case.json"
)
CASE = json.loads(FIXTURE.read_text())


@pytest.mark.parametrize("portfolio_id", sorted(CASE["expected"]))
def test_snapshot_matches_the_app(portfolio_id: str) -> None:
    market = MarketData.from_rows(
        CASE["mf_nav_latest"], CASE["stock_price_latest"], CASE["fx_latest"], CASE["nps_nav_latest"]
    )
    values = snapshot_values(CASE, market, portfolio_id, CASE["today"]).rounded()
    expected = {k: f"{Decimal(str(v)):.2f}" for k, v in CASE["expected"][portfolio_id].items()}
    assert values == expected


def test_usd_values_are_left_out_without_a_rate() -> None:
    market = MarketData.from_rows(CASE["mf_nav_latest"], CASE["stock_price_latest"], [])
    values = snapshot_values(CASE, market, "p-me", CASE["today"])
    assert values.india_stocks_value == Decimal(15000)  # SAMPLEIN only; SMPL is USD
    assert values.us_stocks_value == 0
    assert values.rsu_esop_value == Decimal("142800")
    assert values.espp_value == Decimal("600")


def test_espp_invested_is_unknown_when_a_valued_lot_has_no_cost() -> None:
    lot = {"value_inr": 600, "held_basis_inr": 400}
    unpriced = {"value_inr": None, "held_basis_inr": None}
    assert espp_invested([lot, unpriced], [{"cost_inr": 50}]) == 450
    assert espp_invested([lot, {"value_inr": 5, "held_basis_inr": None}], []) is None
