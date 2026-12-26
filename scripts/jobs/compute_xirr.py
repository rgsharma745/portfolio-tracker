"""Compute and store precomputed XIRR for mutual funds and NPS.

Runs after `fetch_nav` and `fetch_nps_nav` in `.github/workflows/nav.yml`, so the frontend
reads XIRR directly from `mf_xirr` and `nps_xirr` instead of solving at runtime.

Run: `python -m jobs.compute_xirr` from scripts/, with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
"""

from __future__ import annotations

import sys
from collections import defaultdict
from datetime import date
from decimal import Decimal
from typing import Any

from lib.calc import ZERO, dec
from lib.jobs import JobError, fetch_all, run_job, today_ist
from lib.supabase_rest import SupabaseRest
from lib.xirr import xirr

JOB = "compute_xirr"

EXTERNAL_FLOWS: dict[str, int] = {
    "PURCHASE": -1,
    "PURCHASE_SIP": -1,
    "REDEMPTION": 1,
    "DIVIDEND_PAYOUT": 1,
}

LIVE_FLOWS: dict[str, int] = {
    **EXTERNAL_FLOWS,
    "SWITCH_IN": -1,
    "SWITCH_OUT": 1,
    "SWITCH_IN_MERGER": -1,
    "SWITCH_OUT_MERGER": 1,
}


def _mf_position_key(row: dict[str, Any]) -> tuple[str, str | None, str]:
    code = row.get("scheme_code")
    scheme = str(code) if code is not None else " ".join(str(row["scheme_name"]).strip().lower().split())
    folio = row.get("folio")
    return (str(row["portfolio_id"]), None if folio is None else str(folio), scheme)


def _flow_direction(row: dict[str, Any], directions: dict[str, int]) -> int | None:
    """1 for money received, -1 for money paid, None for a row that moved no outside money."""
    transaction_type = str(row["transaction_type"])
    if transaction_type == "REVERSAL":
        # Negative when a purchase failed and its money came back; positive when a payout was undone.
        return 1 if dec(row["amount"]) < ZERO else -1
    return directions.get(transaction_type)


def _mf_cash_flows(
    rows: list[dict[str, Any]],
    directions: dict[str, int] = EXTERNAL_FLOWS,
) -> list[tuple[str, Decimal]]:
    flows: list[tuple[str, Decimal]] = []
    for row in rows:
        if not row.get("amount"):
            continue
        amount = abs(dec(row["amount"]))
        direction = _flow_direction(row, directions)
        if direction and amount != ZERO:
            paid = amount + dec(row.get("stamp_duty") or 0)
            flows.append((str(row["transaction_date"]), paid * direction))
    return flows


def _mf_xirr_with_value(
    flows: list[tuple[str, Decimal]],
    holdings: list[dict[str, Any]],
    today: str,
) -> Decimal | None:
    if any(h["_value"] is None for h in holdings):
        return None
    total_value = sum((h["_value"] for h in holdings), ZERO)
    daily: dict[str, Decimal] = defaultdict(lambda: ZERO)
    for tx_date, amount in flows:
        daily[tx_date] += amount
    if total_value > ZERO:
        daily[today] += total_value
    return xirr(list(daily.items()))


def _compute_mf_rows_for_owner(
    owner_id: str,
    portfolio_ids: list[str],
    holdings: list[dict[str, Any]],
    transactions: list[dict[str, Any]],
    today: str,
) -> list[dict[str, Any]]:
    if not portfolio_ids:
        return []
    active = set(portfolio_ids)
    scoped_holdings = [h for h in holdings if h["portfolio_id"] in active]
    scoped_txs = [t for t in transactions if t["portfolio_id"] in active]

    txs_by_pos: dict[tuple[str, str | None, str], list[dict[str, Any]]] = defaultdict(list)
    for tx in scoped_txs:
        txs_by_pos[_mf_position_key(tx)].append(tx)

    def overall_for(pids: set[str]) -> Decimal | None:
        txs = [t for t in scoped_txs if t["portfolio_id"] in pids]
        positions = {_mf_position_key(t) for t in txs}
        matched = [h for h in scoped_holdings if _mf_position_key(h) in positions]
        return _mf_xirr_with_value(_mf_cash_flows(txs, EXTERNAL_FLOWS), matched, today)

    def live_for(pids: set[str]) -> Decimal | None:
        txs = [t for t in scoped_txs if t["portfolio_id"] in pids]
        positions = {_mf_position_key(t) for t in txs}
        open_holdings = [
            h for h in scoped_holdings if dec(h["units"]) > ZERO and _mf_position_key(h) in positions
        ]
        open_keys = {_mf_position_key(h) for h in open_holdings}
        open_txs = [t for t in txs if _mf_position_key(t) in open_keys]
        return _mf_xirr_with_value(_mf_cash_flows(open_txs, LIVE_FLOWS), open_holdings, today)

    rows: list[dict[str, Any]] = []
    all_xirr = overall_for(active)
    all_live = live_for(active)
    rows.append({
        "owner_id": owner_id,
        "scope": "all",
        "portfolio_id": None,
        "holding_id": None,
        "xirr": str(all_xirr) if all_xirr is not None else None,
        "live_xirr": str(all_live) if all_live is not None else None,
        "as_of": today,
    })

    for pid in portfolio_ids:
        pid_set = {pid}
        p_xirr = overall_for(pid_set)
        p_live = live_for(pid_set)
        rows.append({
            "owner_id": owner_id,
            "scope": "portfolio",
            "portfolio_id": pid,
            "holding_id": None,
            "xirr": str(p_xirr) if p_xirr is not None else None,
            "live_xirr": str(p_live) if p_live is not None else None,
            "as_of": today,
        })

    for h in scoped_holdings:
        pos_txs = txs_by_pos.get(_mf_position_key(h))
        if not pos_txs:
            continue
        pos_xirr = _mf_xirr_with_value(_mf_cash_flows(pos_txs, LIVE_FLOWS), [h], today)
        rows.append({
            "owner_id": owner_id,
            "scope": "position",
            "portfolio_id": h["portfolio_id"],
            "holding_id": h["id"],
            "xirr": str(pos_xirr) if pos_xirr is not None else None,
            "live_xirr": None,
            "as_of": today,
        })

    return rows


def _nps_xirr_for(
    holdings: list[dict[str, Any]],
    contributions: list[dict[str, Any]],
    nps_navs: dict[str, Decimal],
    today: str,
) -> Decimal | None:
    value = ZERO
    unpriced = 0
    for h in holdings:
        units = dec(h["units"])
        code = str(h.get("scheme_code") or "").strip()
        nav = nps_navs.get(code) if code else None
        if nav is None:
            if units > ZERO:
                unpriced += 1
        else:
            value += units * nav
    if unpriced > 0 or value <= ZERO or not contributions:
        return None
    flows: list[tuple[str, Decimal]] = [
        (str(c["contribution_date"]), -dec(c["amount"])) for c in contributions
    ]
    flows.append((today, value))
    return xirr(flows)


def _compute_nps_rows_for_owner(
    owner_id: str,
    portfolio_ids: list[str],
    holdings: list[dict[str, Any]],
    contributions: list[dict[str, Any]],
    nps_navs: dict[str, Decimal],
    today: str,
) -> list[dict[str, Any]]:
    if not portfolio_ids:
        return []
    active = set(portfolio_ids)
    scoped_h = [h for h in holdings if h["portfolio_id"] in active]
    scoped_c = [c for c in contributions if c["portfolio_id"] in active]

    rows: list[dict[str, Any]] = []
    all_xirr = _nps_xirr_for(scoped_h, scoped_c, nps_navs, today)
    rows.append({
        "owner_id": owner_id,
        "scope": "all",
        "portfolio_id": None,
        "account": None,
        "xirr": str(all_xirr) if all_xirr is not None else None,
        "as_of": today,
    })

    for pid in portfolio_ids:
        p_h = [h for h in scoped_h if h["portfolio_id"] == pid]
        p_c = [c for c in scoped_c if c["portfolio_id"] == pid]
        p_xirr = _nps_xirr_for(p_h, p_c, nps_navs, today)
        rows.append({
            "owner_id": owner_id,
            "scope": "portfolio",
            "portfolio_id": pid,
            "account": None,
            "xirr": str(p_xirr) if p_xirr is not None else None,
            "as_of": today,
        })

    accounts = sorted({(r["portfolio_id"], str(r["account"])) for r in [*scoped_h, *scoped_c]})
    for pid, account in accounts:
        a_h = [h for h in scoped_h if h["portfolio_id"] == pid and str(h["account"]) == account]
        a_c = [c for c in scoped_c if c["portfolio_id"] == pid and str(c["account"]) == account]
        a_xirr = _nps_xirr_for(a_h, a_c, nps_navs, today)
        rows.append({
            "owner_id": owner_id,
            "scope": "account",
            "portfolio_id": pid,
            "account": account,
            "xirr": str(a_xirr) if a_xirr is not None else None,
            "as_of": today,
        })

    return rows


def _replace_table(db: SupabaseRest, table: str, rows: list[dict[str, Any]]) -> None:
    resp = db.request("DELETE", f"/rest/v1/{table}", params={"id": "not.is.null"})
    if resp.status_code not in (200, 204):
        raise JobError(f"Could not clear {table} (HTTP {resp.status_code})")
    if rows:
        insert_resp = db.request(
            "POST",
            f"/rest/v1/{table}",
            json=rows,
            prefer="return=minimal",
        )
        if insert_resp.status_code not in (200, 201, 204):
            raise JobError(f"Could not store {table} (HTTP {insert_resp.status_code})")


def _annotate_mf_values(mf_holdings: list[dict[str, Any]], mf_navs: dict[str, Decimal]) -> None:
    for h in mf_holdings:
        units = dec(h["units"])
        if units == ZERO:
            h["_value"] = ZERO
            continue
        code = str(h.get("scheme_code") or "").strip()
        nav = mf_navs.get(code) if code else None
        h["_value"] = units * nav if nav is not None else None


def _group_by_owner(rows: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        grouped[str(row["owner_id"])].append(row)
    return grouped


def work(db: SupabaseRest, *, today: date | None = None) -> dict[str, Any]:
    day = (today or today_ist()).isoformat()

    portfolios = fetch_all(db, "portfolios", "id,owner_id,is_active", is_active="is.true")
    mf_holdings = fetch_all(
        db, "mf_holdings", "id,owner_id,portfolio_id,folio,scheme_code,scheme_name,units", page_by="id"
    )
    mf_transactions = fetch_all(
        db,
        "mf_transactions",
        "id,owner_id,portfolio_id,folio,scheme_code,scheme_name,transaction_date,transaction_type,amount,"
        "stamp_duty",
        page_by="id",
    )
    mf_navs = {
        str(r["scheme_code"]): dec(r["nav"])
        for r in fetch_all(db, "mf_nav_latest", "scheme_code,nav")
    }

    nps_holdings = fetch_all(
        db, "nps_holdings", "id,owner_id,portfolio_id,account,scheme_code,units", page_by="id"
    )
    nps_contributions = fetch_all(
        db, "nps_contributions", "id,owner_id,portfolio_id,account,contribution_date,amount", page_by="id"
    )
    nps_navs = {
        str(r["scheme_code"]): dec(r["nav"])
        for r in fetch_all(db, "nps_nav_latest", "scheme_code,nav")
    }

    # Annotate each MF holding with its current value (0 for closed, None if unpriced).
    _annotate_mf_values(mf_holdings, mf_navs)

    owners_portfolios: dict[str, list[str]] = defaultdict(list)
    for p in portfolios:
        owners_portfolios[str(p["owner_id"])].append(str(p["id"]))

    mf_by_owner_h = _group_by_owner(mf_holdings)
    mf_by_owner_t = _group_by_owner(mf_transactions)
    nps_by_owner_h = _group_by_owner(nps_holdings)
    nps_by_owner_c = _group_by_owner(nps_contributions)

    mf_rows: list[dict[str, Any]] = []
    nps_rows: list[dict[str, Any]] = []
    for owner_id, pids in owners_portfolios.items():
        mf_rows.extend(
            _compute_mf_rows_for_owner(
                owner_id, pids, mf_by_owner_h[owner_id], mf_by_owner_t[owner_id], day
            )
        )
        nps_rows.extend(
            _compute_nps_rows_for_owner(
                owner_id, pids, nps_by_owner_h[owner_id], nps_by_owner_c[owner_id], nps_navs, day
            )
        )

    _replace_table(db, "mf_xirr", mf_rows)
    _replace_table(db, "nps_xirr", nps_rows)

    return {"mf_rows": len(mf_rows), "nps_rows": len(nps_rows), "as_of": day}


if __name__ == "__main__":
    sys.exit(run_job(JOB, work))
