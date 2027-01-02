"""Restoring a backup (tools/restore.py) on the test project with throwaway users."""

from __future__ import annotations

from collections.abc import Iterator
from decimal import Decimal
import json
from pathlib import Path
from uuid import uuid4
import re
import shutil
import subprocess
from typing import Any

import pytest

from jobs.backup import FOREIGN_EXPORT_COLUMNS, TABLES
from lib.jobs import JobError, fetch_all
from lib.supabase_rest import SupabaseRest
from tools import restore as tool

from .conftest import AuthUser, Target, _make_user


@pytest.fixture
def owner(service: SupabaseRest, anon: SupabaseRest) -> Iterator[AuthUser]:
    yield from _make_user(service, anon)


@pytest.fixture
def new_owner(service: SupabaseRest, anon: SupabaseRest) -> Iterator[AuthUser]:
    yield from _make_user(service, anon)


def add(db: SupabaseRest, table: str, row: dict[str, Any]) -> str:
    resp = db.insert(table, row)
    assert resp.status_code == 201, f"{table}: {resp.status_code} {resp.text}"
    return str(resp.json()[0]["id"])


def seed(db: SupabaseRest, owner_id: str) -> None:
    """One or more rows in every backed-up table, with numbers that must survive exactly."""
    o = {"owner_id": owner_id}
    p = add(db, "portfolios", {**o, "name": "Me", "us_cash": "250.25"})
    q = add(db, "portfolios", {**o, "name": "Wife", "sort_order": 1})
    add(db, "mf_holdings", {**o, "portfolio_id": p, "scheme_code": "120503",
                            "scheme_name": "Fund", "units": "1234.5678", "invested": "56789.12"})
    for index, kind in enumerate(("PURCHASE", "PURCHASE_SIP", "SWITCH_IN", "REDEMPTION", "SWITCH_OUT", "DIVIDEND_PAYOUT")):
        add(db, "mf_transactions", {
            **o, "portfolio_id": p, "source_key": f"{index:064x}", "scheme_name": "Fund",
            "folio": "folio", "transaction_date": "2026-10-01", "transaction_type": kind,
            "description": kind, "amount": "100.50",
            "stamp_duty": "0.01" if kind == "PURCHASE" else None,
        })
    add(db, "stock_holdings", {**o, "portfolio_id": q, "market": "US", "symbol": "SMPL",
                               "currency": "USD", "quantity": 3, "invested": "450.25"})
    add(db, "us_syncs", {**o, "portfolio_id": p, "cash": "250.25"})
    add(db, "us_sync_holdings", {**o, "portfolio_id": p, "symbol": "SMPL", "quantity": "1.123456789",
                                 "avg_price": "30", "invested": "33.70"})
    add(db, "foreign_wallet_movements", {
        **o, "portfolio_id": p, "entry_date": "2026-10-01", "side": "deposit",
        "inr_amount": "900", "exchange_rate": "90.035", "amount": "9.999999999999999999",
    })
    add(db, "foreign_wallet_movements", {
        **o, "portfolio_id": p, "entry_date": "2026-10-03", "side": "dividend", "symbol": "SMPL",
        "name": "Sample Networks", "gross_amount": "1.50", "tax_withheld": "0.20", "amount": "1.30",
    })
    add(db, "foreign_trades", {
        **o, "portfolio_id": p, "entry_date": "2026-10-02", "side": "buy", "symbol": "SMPL",
        "quantity": "0.100000000000000001", "price": "30", "amount": "3", "commission": "0.01",
        "sequence_no": 1,
    })
    add(db, "foreign_holding_adjustments", {
        **o, "portfolio_id": p, "symbol": "SMPL", "effective_on": "2026-10-03", "kind": "override",
        "quantity": "0.100000000000000001",
    })
    add(db, "foreign_companies", {
        **o, "symbol": "SMPL", "name": "Sample Networks", "country_name": "United States of America",
        "country_code": "2", "address": "1 Sample Street", "zip_code": "01234", "entity_nature": "Company",
    })
    security = add(db, "equity_securities", {
        **o, "name": "Sample Networks", "symbol": "SMPL", "country_code": "2", "zip_code": "01234",
    })
    g = {**o, "portfolio_id": p}
    grant = add(db, "equity_grants", {
        **g, "security_id": security, "kind": "RSU", "label": "G1",
        "granted_on": "2024-05-01", "quantity": 100,
    })
    tranche = add(db, "equity_schedule", {
        **g, "grant_id": grant, "scheduled_on": "2025-06-01", "quantity": 40,
    })
    event = add(db, "equity_events", {
        **g, "grant_id": grant, "schedule_id": tranche, "kind": "vest", "occurred_on": "2025-06-01",
        "allotted_on": "2025-06-01", "quantity": 40, "fmv": 20, "fx": "85.0001", "currency": "USD",
    })
    sale = add(db, "equity_sales", {
        **g, "security_id": security, "sold_on": "2025-07-01", "price": 25, "fx": 85,
        "currency": "USD",
    })
    add(db, "equity_sale_lots", {**g, "sale_id": sale, "event_id": event, "quantity": 10})
    wallet = add(db, "espp_wallets", {
        **g, "security_id": security, "currency": "INR", "mode": "pooled", "tracked_from": "2025-01-01",
    })
    offering = add(db, "espp_offerings", {
        **g, "wallet_id": wallet, "label": "January offering", "starts_on": "2025-01-01", "ends_on": "2026-01-01",
    })
    add(db, "espp_wallet_entries", {
        **g, "wallet_id": wallet, "kind": "deduction", "posted_on": "2025-01-01", "amount": 10000,
    })
    purchase = add(db, "espp_purchases", {
        **g, "wallet_id": wallet, "offering_id": offering, "purchased_on": "2025-06-01",
        "delivered_on": "2025-06-01", "funded_on": "2025-06-01", "quantity": 2,
        "price": 40, "currency": "USD", "wallet_amount": 8000, "reported_gain_inr": 300,
        "tax_units": 0.25, "tax_paid_inr": 816.75,
    })
    add(db, "equity_sale_lots", {**g, "sale_id": sale, "espp_purchase_id": purchase, "quantity": 1})
    add(db, "savings_accounts", {**o, "portfolio_id": p, "bank": "HDFC", "balance": "-1500.50"})
    add(db, "pf_companies", {**o, "portfolio_id": p, "company": "Acme",
                              "start_date": "2024-01-01", "exit_date": None})
    add(db, "pf_entries", {**o, "portfolio_id": p, "company": "Acme", "wage_month": "Oct",
                           "wage_year": 2026, "transaction_date": "2026-11-05",
                           "contribution_type": "monthly", "employee_amount": "1800.00",
                           "employer_amount": "550.00", "pension_amount": "1250"})
    add(db, "ppf_entries", {**o, "portfolio_id": q, "account": "SBI PPF",
                            "entry_date": "2026-04-05", "entry_type": "investment",
                            "amount": "150000.00"})
    add(db, "nps_holdings", {**o, "portfolio_id": p, "account": "Rahul PRAN", "scheme_class": "E",
                             "scheme_code": "SM008001", "scheme_name": "HDFC Scheme E",
                             "units": "1234.5678", "units_as_of": "2026-10-31"})
    add(db, "nps_contributions", {**o, "portfolio_id": p, "account": "Rahul PRAN",
                                  "contribution_date": "2026-10-05", "contributor": "employer",
                                  "amount": "8123.45"})
    add(db, "fixed_deposits", {**o, "portfolio_id": q, "bank": "SBI", "start_date": "2026-04-05",
                               "maturity_date": "2027-04-05", "principal": "100000.00",
                               "rate": "7.100", "compounding": "monthly"})
    insured = add(db, "insurance_policies", {**o, "portfolio_id": q, "policy_type": "savings",
                                   "insurer": "Sample Life", "plan_name": "Sample Endowment",
                                   "policy_number": "SMPL-001", "cover_amount": "1000000.00",
                                   "premium": "48250.50", "premium_frequency": "half_yearly",
                                   "start_date": "2020-04-05", "next_due_date": "2027-04-05",
                                   "last_premium_date": "2039-10-05", "end_date": "2040-04-05",
                                   "maturity_amount": "1850000.00", "nominee": "Sample Nominee",
                                   "notes": "Paid online"})
    add(db, "insurance_payments", {**o, "policy_id": insured, "paid_on": "2026-10-03",
                                   "amount": "48250.50", "due_date": "2026-10-05"})
    add(db, "stock_trades", {**o, "portfolio_id": q, "symbol": "SAMPLEIN", "side": "buy",
                             "entry_date": "2024-10-03", "quantity": "10.0000",
                             "price": "529.4500", "instrument_id": "a1b2c3d4e5",
                             "trade_id": "1000001", "order_id": "1000000000000000001",
                             "external_trade_type": "primary"})
    add(db, "stock_symbol_map", {**o, "trade_symbol": "OLDSMPL", "holding_symbol": "SAMPLEIN"})
    add(db, "dividends", {**o, "portfolio_id": q, "market": "US", "symbol": "SMPL",
                          "paid_on": "2026-09-11", "amount_inr": "6890.15", "amount_usd": "82.40",
                          "exchange_rate": "83.620000", "amount_usd_after_tax": "61.80",
                          "amount_inr_after_tax": "5167.72"})
    card = add(db, "credit_cards", {**o, "portfolio_id": p, "name": "Card", "bill_day": 14,
                                    "due_day": 3})
    add(db, "card_bills", {**o, "card_id": card, "statement_month": "2026-10-01",
                           "due_date": "2026-11-03", "amount": "5000.00", "paid_amount": "1000"})
    category = add(db, "expense_categories", {**o, "name": "Subscriptions"})
    spending = {**o, "portfolio_id": p, "category_id": category}
    add(db, "expense_budgets", {**spending, "from_month": "2026-10-01", "amount": "1500.50"})
    recurring = add(db, "recurring_expenses", {
        **spending, "amount": "499.99", "day_of_month": 31, "start_month": "2026-10-01",
        "paid_by": "card", "card_id": card, "note": "Sample plan"})
    add(db, "expense_entries", {
        **spending, "spent_on": "2026-10-31", "amount": "499.99", "paid_by": "card",
        "card_id": card, "recurring_id": recurring, "recurring_month": "2026-10-01"})
    add(db, "portfolio_snapshots", {**o, "portfolio_id": p, "snap_date": "2026-10-31",
                                    "mf_value": "70123.45"})
    add(db, "settings", {**o, "key": "portfolio_scope", "value": {"ids": [p]}})


def snapshot(db: SupabaseRest, owner_id: str) -> tool.Backup:
    """The owner's rows, as the Backup job exports them."""
    return {
        t: fetch_all(db, t, FOREIGN_EXPORT_COLUMNS.get(t, "*"), owner_id=f"eq.{owner_id}")
        for t in TABLES
    }


def by_id(backup: tool.Backup) -> dict[str, dict[str, dict[str, Any]]]:
    return {t: {r["id"]: r for r in rows} for t, rows in backup.items()}


def counts(db: SupabaseRest, owner_id: str) -> dict[str, int]:
    return {t: len(rows) for t, rows in snapshot(db, owner_id).items()}


@pytest.mark.parametrize("legacy", [False, True])
def test_restores_lost_data_exactly(service: SupabaseRest, owner: AuthUser, legacy: bool) -> None:
    seed(service, owner.id)
    backup = snapshot(service, owner.id)
    expected = {
        "PURCHASE": "buy", "PURCHASE_SIP": "buy", "SWITCH_IN": "buy",
        "REDEMPTION": "sell", "SWITCH_OUT": "sell", "DIVIDEND_PAYOUT": None,
    }
    assert {row["transaction_type"]: row["transaction_side"] for row in backup["mf_transactions"]} == expected
    restore_input = backup if not legacy else {
        **backup,
        "mf_transactions": [
            {key: value for key, value in row.items() if key != "transaction_side"}
            for row in backup["mf_transactions"]
        ],
        "foreign_holding_adjustments": [
            {**row, "invested": "3.50", "shares_before": None, "shares_after": None}
            for row in backup["foreign_holding_adjustments"]
        ],
    }
    tool._wipe(service, f"in.({owner.id})")
    assert sum(counts(service, owner.id).values()) == 0

    after = tool.restore(service, restore_input)

    assert after == {t: len(rows) for t, rows in backup.items()}
    holdings = fetch_all(service, "foreign_holdings", "quantity::text,invested::text",
                         owner_id=f"eq.{owner.id}")
    assert len(holdings) == 1
    assert holdings[0]["quantity"] == backup["foreign_trades"][0]["quantity"]
    assert Decimal(holdings[0]["invested"]) == Decimal("3.01")
    # Same ids, same values (numeric strings included), same links between tables.
    assert by_id(snapshot(service, owner.id)) == by_id(backup)


def test_restores_legacy_split_before_same_day_trade(service: SupabaseRest, owner: AuthUser) -> None:
    seed(service, owner.id)
    backup = snapshot(service, owner.id)
    adjustment, = backup["foreign_holding_adjustments"]
    trade, = backup["foreign_trades"]
    backup["foreign_holding_adjustments"] = [{
        **adjustment, "kind": "split", "quantity": None, "shares_before": 1, "shares_after": 2,
    }]
    backup["foreign_trades"].append({
        **{key: value for key, value in trade.items() if key != "id"},
        "entry_date": adjustment["effective_on"], "side": "sell", "sequence_no": 2,
        "quantity": "0.150000000000000001", "amount": "4.50", "commission": "0",
        "id": str(uuid4()),
    })
    tool.restore(service, backup, replace=True)
    restored, = snapshot(service, owner.id)["foreign_holding_adjustments"]
    assert restored == {**adjustment, "kind": "opening", "quantity": "0.200000000000000002"}
    holding, = fetch_all(service, "foreign_holdings", "quantity::text", owner_id=f"eq.{owner.id}")
    assert Decimal(holding["quantity"]) == Decimal("0.050000000000000001")


def test_refuses_to_write_over_existing_rows(service: SupabaseRest, owner: AuthUser) -> None:
    seed(service, owner.id)
    backup = snapshot(service, owner.id)
    with pytest.raises(JobError, match="--replace"):
        tool.restore(service, backup)
    assert by_id(snapshot(service, owner.id)) == by_id(backup)


def test_replace_returns_to_the_backup(service: SupabaseRest, owner: AuthUser) -> None:
    seed(service, owner.id)
    backup = snapshot(service, owner.id)
    # Changes after the backup: an edited balance, a new account, a deleted card.
    account = backup["savings_accounts"][0]["id"]
    service.update("savings_accounts", {"balance": 1}, id=f"eq.{account}")
    me = backup["portfolios"][0]["id"]
    add(service, "savings_accounts", {"owner_id": owner.id, "portfolio_id": me, "bank": "New"})
    service.delete("credit_cards", id=f"eq.{backup['credit_cards'][0]['id']}")

    tool.restore(service, backup, replace=True)

    assert by_id(snapshot(service, owner.id)) == by_id(backup)


def test_failed_replace_puts_the_previous_rows_back(
    service: SupabaseRest, owner: AuthUser
) -> None:
    seed(service, owner.id)
    before = snapshot(service, owner.id)
    broken = json.loads(json.dumps(before))
    broken["card_bills"][0]["amount"] = "-5"  # violates the amount check, after other tables

    with pytest.raises(JobError, match="previous rows were put back"):
        tool.restore(service, broken, replace=True)

    assert by_id(snapshot(service, owner.id)) == by_id(before)


def test_failed_restore_into_an_empty_project_leaves_it_empty(
    service: SupabaseRest, owner: AuthUser
) -> None:
    seed(service, owner.id)
    backup = json.loads(json.dumps(snapshot(service, owner.id)))
    tool._wipe(service, f"in.({owner.id})")
    backup["card_bills"][0]["amount"] = "-5"

    with pytest.raises(JobError, match="card_bills"):
        tool.restore(service, backup)

    assert sum(counts(service, owner.id).values()) == 0


def test_into_a_new_project_with_a_new_owner_id(
    service: SupabaseRest, owner: AuthUser, new_owner: AuthUser
) -> None:
    seed(service, owner.id)
    backup = snapshot(service, owner.id)
    tool._wipe(service, f"in.({owner.id})")  # the old project is gone

    tool.restore(service, tool.with_owner(backup, new_owner.id))

    restored = by_id(snapshot(service, new_owner.id))
    expected = by_id(tool.with_owner(backup, new_owner.id))
    assert restored == expected
    assert sum(counts(service, owner.id).values()) == 0


def test_owner_must_exist(service: SupabaseRest) -> None:
    ghost = "00000000-0000-4000-8000-000000000000"
    backup = {t: [] for t in TABLES}
    backup["portfolios"] = [{"id": ghost, "owner_id": ghost, "name": "x"}]
    with pytest.raises(JobError, match="--owner-email"):
        tool.restore(service, backup)


@pytest.mark.parametrize("portfolio_owner", [None, "00000000-0000-4000-8000-000000000002"])
def test_rows_must_belong_to_their_owners_portfolio(portfolio_owner: str | None) -> None:
    me = "00000000-0000-4000-8000-000000000001"
    backup: tool.Backup = {t: [] for t in TABLES}
    backup["portfolios"] = [{"id": "mine", "owner_id": me}]
    if portfolio_owner:
        backup["portfolios"].append({"id": "other", "owner_id": portfolio_owner})
    backup["savings_accounts"] = [{"owner_id": me, "portfolio_id": "mine"}]
    tool.check_portfolios(backup)
    backup["savings_accounts"].append({"owner_id": me, "portfolio_id": "other"})
    with pytest.raises(JobError, match="savings_accounts: a row's portfolio"):
        tool.check_portfolios(backup)


def test_with_owner_needs_a_single_owner_backup() -> None:
    backup = {t: [] for t in TABLES}
    backup["portfolios"] = [
        {"owner_id": "00000000-0000-0000-0000-000000000001"},
        {"owner_id": "00000000-0000-0000-0000-000000000002"},
    ]
    with pytest.raises(JobError, match="single owner"):
        tool.with_owner(backup, "00000000-0000-0000-0000-000000000003")


def test_load_backup_rejects_other_files(tmp_path: Path) -> None:
    junk = tmp_path / "junk.json"
    junk.write_text('{"rows": []}')
    with pytest.raises(JobError, match="Not a backup"):
        tool.load_backup(junk)
    odd = tmp_path / "odd.json"
    odd.write_text('{"tables": {"auth_users": []}}')
    with pytest.raises(JobError, match="Unknown tables"):
        tool.load_backup(odd)
    with pytest.raises(JobError, match="--identity"):
        tool.load_backup(tmp_path / "backup.json.age")


def test_load_backup_checks_paths_before_reading(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(JobError, match="not a file"):
        tool.load_backup(tmp_path / "missing.json")
    folder = tmp_path / "folder.json"
    folder.mkdir()
    with pytest.raises(JobError, match="not a file"):
        tool.load_backup(folder)
    wrong = tmp_path / "notes.txt"
    wrong.write_text("{}")
    with pytest.raises(JobError, match=r"\.json or \.age"):
        tool.load_backup(wrong)
    age = tmp_path / "backup.json.age"
    age.write_bytes(b"x")
    with pytest.raises(JobError, match="--identity key is not a file"):
        tool.load_backup(age, tmp_path / "no-key.txt")
    big = tmp_path / "big.json"
    big.write_text("{}")
    monkeypatch.setattr(tool, "MAX_FILE_BYTES", 1)
    with pytest.raises(JobError, match="larger than"):
        tool.load_backup(big)


def test_input_file_returns_an_absolute_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / "-backup.json").write_text("{}")
    monkeypatch.chdir(tmp_path)
    resolved = tool.input_file(Path("-backup.json"), "backup", tool.BACKUP_SUFFIXES)
    assert resolved.is_absolute()
    assert not str(resolved).startswith("-")


@pytest.mark.skipif(not shutil.which("age"), reason="age is not installed")
def test_age_backup_round_trip(tmp_path: Path, service: SupabaseRest, owner: AuthUser) -> None:
    """The real path: the Backup job's encrypted file, decrypted in memory and restored."""
    from jobs.backup import encrypt

    key = tmp_path / "key.txt"
    subprocess.run(["age-keygen", "-o", str(key)], check=True, capture_output=True)
    recipient = next(
        line.split(": ")[1] for line in key.read_text().splitlines() if "public key" in line
    )
    seed(service, owner.id)
    backup = snapshot(service, owner.id)
    out = tmp_path / "backup.json.age"
    encrypt(json.dumps({"tables": backup}, default=str).encode(), recipient, out)
    tool._wipe(service, f"in.({owner.id})")

    tool.restore(service, tool.load_backup(out, key))

    assert by_id(snapshot(service, owner.id)) == by_id(backup)
    other = tmp_path / "other.txt"
    subprocess.run(["age-keygen", "-o", str(other)], check=True, capture_output=True)
    with pytest.raises(JobError, match="wrong key"):
        tool.load_backup(out, other)


def test_cli_shows_a_plan_and_needs_confirmation(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
    target: Target,
    service: SupabaseRest,
    owner: AuthUser,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", target.url)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", target.service_key)
    seed(service, owner.id)
    backup = snapshot(service, owner.id)
    path = tmp_path / "backup.json"
    path.write_text(json.dumps({"tables": backup}))

    # Rows exist and no --replace: plan shown, nothing written.
    assert tool.main([str(path)]) == 1
    out = capsys.readouterr().out
    assert "portfolios" in out
    assert "Add --replace" in out

    # --replace but the confirmation is not typed: cancelled.
    service.update("savings_accounts", {"balance": 1}, owner_id=f"eq.{owner.id}")
    monkeypatch.setattr("builtins.input", lambda _prompt: "no")
    assert tool.main([str(path), "--replace"]) == 1
    assert snapshot(service, owner.id)["savings_accounts"][0]["balance"] == 1

    monkeypatch.setattr("builtins.input", lambda _prompt: "RESTORE")
    assert tool.main([str(path), "--replace"]) == 0
    assert by_id(snapshot(service, owner.id)) == by_id(backup)
    # Only names and counts are printed, never values.
    assert "HDFC" not in capsys.readouterr().out


def test_cli_into_a_new_owner_by_email(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    target: Target,
    service: SupabaseRest,
    owner: AuthUser,
    new_owner: AuthUser,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", target.url)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", target.service_key)
    seed(service, owner.id)
    backup = snapshot(service, owner.id)
    tool._wipe(service, f"in.({owner.id})")
    path = tmp_path / "backup.json"
    path.write_text(json.dumps({"tables": backup}))
    email = next(
        u["email"]
        for u in service.request("GET", "/auth/v1/admin/users", params={"per_page": "1000"})
        .json()["users"]
        if u["id"] == new_owner.id
    )

    assert tool.main([str(path), "--owner-email", email.upper(), "--yes"]) == 0
    assert counts(service, new_owner.id) == {t: len(rows) for t, rows in backup.items()}
    assert tool.main([str(path), "--owner-email", "nobody@example.com", "--yes"]) == 1


def test_backup_covers_the_same_tables_as_the_app_export() -> None:
    # The owner's JSON export (Settings) and the weekly backup must list the same tables.
    source = (Path(__file__).resolve().parents[2]
              / "web/src/app/core/data/export.service.ts").read_text()
    equity = source.split("EQUITY_TABLES = [", 1)[1].split("] as const", 1)[0]
    block = source.split("EXPORT_TABLES = [", 1)[1].split("] as const", 1)[0]
    assert re.findall(r"'([a-z_]+)'", block.replace("...EQUITY_TABLES", equity)) == list(TABLES)


def test_legacy_rsu_backup_restores_other_assets(tmp_path: Path) -> None:
    path = tmp_path / "backup.json"
    owner_id = "00000000-0000-0000-0000-000000000001"
    legacy_snapshot = {"id": "snapshot", "owner_id": owner_id, "mf_value": 100, "rsu_vested_value": 200}
    path.write_text(json.dumps({"tables": {
        "rsu_grants": [{"owner_id": "owner"}],
        "portfolio_snapshots": [legacy_snapshot],
    }}))
    loaded = tool.load_backup(path)
    assert "rsu_grants" not in loaded
    assert loaded["equity_grants"] == []
    assert loaded["portfolio_snapshots"] == [{"id": "snapshot", "owner_id": owner_id, "mf_value": 100}]


def test_restore_rejects_invalid_owner_ids(tmp_path: Path) -> None:
    path = tmp_path / "backup.json"
    path.write_text(json.dumps({"tables": {"portfolios": [{"owner_id": "invalid"}]}}))
    with pytest.raises(JobError, match="valid owner UUID"):
        tool.load_backup(path)

    backup = {t: [] for t in TABLES}
    with pytest.raises(JobError, match="valid owner UUID"):
        tool.with_owner(backup, "invalid")
