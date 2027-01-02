"""Weekly backup: every owner table as JSON, encrypted with `age` before it touches disk.

The plaintext only exists in memory and is piped straight to `age`. With BACKUP_PUSH=1 (the
workflow sets it) the encrypted file is committed and pushed from BACKUP_DIR, a checkout of the
private backup repo, and the job fails if the push does. Decrypt with
`age -d -i key.txt backup-YYYY-MM-DD.json.age > backup.json` (docs/RUNBOOK.md).

Needs BACKUP_AGE_RECIPIENT (an age public key, `age1...`) and the `age` command.
Run: `python -m jobs.backup` from scripts/ (BACKUP_DIR sets the output folder).
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from lib.jobs import JobError, fetch_all, run_job, today_ist
from lib.supabase_rest import SupabaseRest

JOB = "backup"

# The owner's own data, the same list as the app's JSON export (web/src/app/core/data/export.service.ts).
TABLES = (
    "portfolios",
    "mf_holdings",
    "mf_transactions",
    "stock_holdings",
    "stock_trades",
    "stock_symbol_map",
    "us_syncs",
    "us_sync_holdings",
    "foreign_wallet_movements",
    "foreign_trades",
    "foreign_holding_adjustments",
    "foreign_companies",
    "equity_securities",
    "equity_grants",
    "equity_schedule",
    "equity_events",
    "espp_wallets",
    "espp_offerings",
    "espp_wallet_entries",
    "espp_purchases",
    "equity_sales",
    "equity_sale_lots",
    "savings_accounts",
    "pf_companies",
    "pf_entries",
    "ppf_entries",
    "nps_holdings",
    "nps_contributions",
    "fixed_deposits",
    "insurance_policies",
    "insurance_payments",
    "dividends",
    "credit_cards",
    "card_bills",
    "expense_categories",
    "expense_budgets",
    "recurring_expenses",
    "expense_entries",
    "portfolio_snapshots",
    "settings",
)

# JSON readers otherwise round long decimal values through binary floats.
FOREIGN_EXPORT_COLUMNS = {
    "foreign_wallet_movements": (
        "id,owner_id,portfolio_id,currency,entry_date,side,"
        "inr_amount::text,gst::text,tcs::text,bank_fee::text,exchange_rate::text,amount::text,"
        "symbol,name,gross_amount::text,tax_withheld::text"
    ),
    "foreign_holding_adjustments": (
        "id,owner_id,portfolio_id,symbol,effective_on,kind,quantity::text"
    ),
    "foreign_trades": (
        "id,owner_id,portfolio_id,market,currency,entry_date,side,symbol,sequence_no,"
        "quantity::text,price::text,amount::text,commission::text"
    ),
}


def export(db: SupabaseRest) -> dict[str, Any]:
    # Read all ledger tables from the same database transaction.
    response = db.rpc("export_equity_ledger", {})
    if response.status_code != 200:
        raise JobError(f"Could not export employee equity (HTTP {response.status_code})")
    equity = response.json()
    tables = {
        table: equity[table] if table in equity else fetch_all(db, table, FOREIGN_EXPORT_COLUMNS.get(table, "*"), page_by="id")
        for table in TABLES
    }
    portfolios = {(row["owner_id"], row["id"]) for row in tables["portfolios"]}
    if any(
        (row["owner_id"], row["portfolio_id"]) not in portfolios
        for table in ("equity_grants", "equity_sales", "espp_wallets", *FOREIGN_EXPORT_COLUMNS)
        for row in tables[table]
    ):
        raise JobError("A portfolio changed during backup. Run the backup again.")
    return {"exported_at": datetime.now(UTC).isoformat(), "tables": tables}


def encrypt(plaintext: bytes, recipient: str, out: Path) -> None:
    if not shutil.which("age"):
        raise JobError("The `age` command is not installed")
    result = subprocess.run(
        ["age", "--recipient", recipient, "--output", str(out)],
        input=plaintext,
        capture_output=True,
        check=False,
        timeout=120,
    )
    if result.returncode != 0:
        detail = result.stderr.decode(errors="replace").strip()
        msg = f"age could not encrypt the backup (exit {result.returncode})"
        if detail:
            msg = f"{msg}: {detail}"
        raise JobError(msg)


def _git(repo: Path, *args: str) -> str:
    try:
        result = subprocess.run(
            ["git", "-C", str(repo), *args], capture_output=True, text=True, check=False, timeout=120
        )
    except subprocess.TimeoutExpired as exc:
        raise JobError("git timed out while saving the backup") from exc
    if result.returncode != 0:
        raise JobError(f"git could not save the backup: {result.stderr.strip()}")
    return result.stdout.strip()


def require_checkout(repo: Path) -> None:
    """BACKUP_DIR must be the top of its own checkout, never a folder inside this public repo."""
    if not (repo / ".git").exists():
        raise JobError("BACKUP_PUSH needs BACKUP_DIR to be a checkout of the private backup repo")


def push(out: Path) -> None:
    """Commits one encrypted file to the backup repo and pushes it."""
    repo = out.parent
    _git(repo, "add", "--", out.name)
    _git(
        repo,
        "-c", "user.name=portfolio-tracker-jobs",
        "-c", "user.email=portfolio-tracker-jobs@users.noreply.github.com",
        "commit", "--quiet", "-m", f"Add {out.name}", "--", out.name,
    )
    _git(repo, "push", "--quiet", "origin", "HEAD")


def work(db: SupabaseRest) -> dict[str, Any]:
    recipient = os.environ.get("BACKUP_AGE_RECIPIENT", "").strip()
    if not recipient.startswith("age1"):
        raise JobError("BACKUP_AGE_RECIPIENT must be an age public key (age1...)")
    out_dir = Path(os.environ.get("BACKUP_DIR", "backup-out"))
    pushing = os.environ.get("BACKUP_PUSH") == "1"
    if pushing:
        require_checkout(out_dir)
    data = export(db)
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"backup-{today_ist().isoformat()}.json.age"
    encrypt(json.dumps(data, indent=1, default=str).encode(), recipient, out)
    if pushing:
        push(out)
    return {"file": out.name, "rows": {t: len(rows) for t, rows in data["tables"].items()}}


if __name__ == "__main__":
    sys.exit(run_job(JOB, work))
