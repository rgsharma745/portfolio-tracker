"""Export a production backup and restore it into the local Supabase stack in one go.

    python -m tools.sync_prod_to_local
    python -m tools.sync_prod_to_local --identity ~/portfolio-backup-key.txt
    python -m tools.sync_prod_to_local --backup ~/Downloads/backup-2026-12-08.json.age
    python -m tools.sync_prod_to_local --skip-market-data --yes

Reads production settings from `scripts/.env.prod` (unless `--backup` is given) and local
settings from `scripts/.env.local`, runs `jobs.backup`, starts the local Supabase stack
(`npm run db:start`), restores into a local user with `--replace`, and refills local market
data and XIRR via `tools.run_local`. The user is `--owner-email`, else `LOCAL_OWNER_EMAIL` in
`scripts/.env.local`, else `test@portfolio-tracker.com`; it must already exist.

Before exporting, it checks that `--identity` opens what `BACKUP_AGE_RECIPIENT` encrypts.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from jobs.backup import encrypt
from lib.jobs import JobError, today_ist
from lib.supabase_rest import SupabaseRest
from tools import run_local, run_prod
from tools.restore import BACKUP_SUFFIXES, decrypt, input_file
from tools.run_prod import SCRIPTS_DIR, SetupError, load_settings, parse_env_file

REPO_ROOT = SCRIPTS_DIR.parent
WEB_DIR = REPO_ROOT / "web"
DEFAULT_IDENTITY = Path("~/portfolio-backup-key.txt")
DEFAULT_OWNER_EMAIL = "test@portfolio-tracker.com"
MARKET_DATA_JOBS: tuple[str, ...] = ("fetch_nav", "fetch_nps_nav", "fetch_prices", "fetch_fa_data","compute_xirr")


def _local_owner_email(env_file: Path) -> str:
    """LOCAL_OWNER_EMAIL from the local settings file, else the user `npm run db:start` creates."""
    key = "LOCAL_OWNER_EMAIL"
    values = parse_env_file(env_file.read_text(encoding="utf-8"), (key,)) if env_file.is_file() else {}
    return values.get(key) or DEFAULT_OWNER_EMAIL


def _resolve_backup_path(settings: dict[str, str]) -> Path:
    raw_dir = settings.get("BACKUP_DIR") or "backup-out"
    out_dir = Path(raw_dir)
    if not out_dir.is_absolute():
        out_dir = SCRIPTS_DIR / out_dir
    return out_dir / f"backup-{today_ist().isoformat()}.json.age"


def _check_backup_key(recipient: str, identity: Path) -> None:
    """Fails unless `identity` opens what `recipient` encrypts, tried on an empty test file."""
    with tempfile.TemporaryDirectory() as folder:
        probe = Path(folder) / "probe.age"
        encrypt(b"", recipient, probe)
        try:
            decrypt(probe, identity)
        except JobError as exc:
            raise JobError(
                f"{identity} cannot open backups made with BACKUP_AGE_RECIPIENT. "
                f"Nothing was exported. {_recipient_hint()}"
            ) from exc


def _recipient_hint() -> str:
    """Where the recipient came from, and so what to change. Never prints a key."""
    key = "BACKUP_AGE_RECIPIENT"
    env_file = run_prod.ENV_FILE
    in_shell = os.environ.get(key, "").strip()
    values = parse_env_file(env_file.read_text(encoding="utf-8"), (key,)) if env_file.is_file() else {}
    in_file = values.get(key, "")
    if in_shell and in_file and in_shell != in_file:
        return f"A shell variable overrides {env_file.name}: run `unset {key}` and try again."
    source = env_file.name if in_file else "your shell"
    return f"Pass the matching private key with --identity, or correct {key} in {source}."


def _clean_env(overrides: dict[str, str] | None = None) -> dict[str, str]:
    """Returns os.environ without Supabase/backup keys, plus optional overrides."""
    env = {
        k: v
        for k, v in os.environ.items()
        if k not in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "BACKUP_AGE_RECIPIENT", "BACKUP_DIR")
    }
    if overrides:
        env.update(overrides)
    return env


def _run_step(cmd: list[str], *, cwd: Path, env: dict[str, str] | None = None, label: str) -> None:
    rc = subprocess.run(cmd, cwd=cwd, env=env, check=False).returncode
    if rc != 0:
        raise JobError(f"{label} failed (exit {rc})")


def _parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="python -m tools.sync_prod_to_local",
        description=__doc__.split("\n\n")[0],
    )
    parser.add_argument(
        "--identity",
        type=Path,
        default=DEFAULT_IDENTITY,
        help=f"age private key file for .age backups (default: {DEFAULT_IDENTITY})",
    )
    parser.add_argument(
        "--backup",
        type=Path,
        help="use an existing .json or .json.age backup file instead of exporting from production",
    )
    parser.add_argument(
        "--owner-email",
        help=f"local user to restore into (default: LOCAL_OWNER_EMAIL in .env.local, else {DEFAULT_OWNER_EMAIL})",
    )
    parser.add_argument(
        "--skip-market-data",
        action="store_true",
        help="skip fetching NAVs and stock prices into the local database",
    )
    parser.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    return parser.parse_args(argv)


def _confirm_prompt() -> bool:
    try:
        answer = input("Proceed? [y/N] ").strip().lower()
    except EOFError:
        answer = ""
    return answer in ("y", "yes")


def _export_or_use_backup(
    backup_file: Path | None, prod_settings: dict[str, str]
) -> Path:
    if backup_file is not None:
        print("\n[1/4] Using existing backup file...")
        return backup_file
    print("\n[1/4] Exporting production backup...")
    _run_step(
        [sys.executable, "-m", "jobs.backup"],
        cwd=SCRIPTS_DIR,
        env=_clean_env(prod_settings),
        label="Production backup",
    )
    resolved = _resolve_backup_path(prod_settings)
    if not resolved.is_file():
        raise JobError(f"Expected backup file was not created: {resolved}")
    return resolved


def _clear_seeded_fx(local_settings: dict[str, str]) -> None:
    """Removes any seeded/manual USDINR row so fetch_prices stores the real rate."""
    db = SupabaseRest(local_settings["SUPABASE_URL"], local_settings["SUPABASE_SERVICE_ROLE_KEY"])
    resp = db.delete("fx_latest", pair="eq.USDINR")
    if resp.status_code not in (200, 204):
        print(f"warning: could not clear fx_latest (HTTP {resp.status_code})", file=sys.stderr)


def _fetch_market_data(skip: bool, local_settings: dict[str, str]) -> None:
    if skip:
        print("\n[4/4] Skipping market data fetch (--skip-market-data).")
        return
    print("\n[4/4] Fetching market data into local Supabase...")
    _clear_seeded_fx(local_settings)
    clean = _clean_env()
    for job in MARKET_DATA_JOBS:
        rc = subprocess.run(
            [sys.executable, "-m", "tools.run_local", job, "--yes"],
            cwd=SCRIPTS_DIR,
            env=clean,
            check=False,
        ).returncode
        if rc != 0:
            print(f"warning: {job} exited with {rc}; continuing.", file=sys.stderr)


def main(argv: list[str] | None = None) -> int:
    opts = _parse_args(argv)

    try:
        prod_settings: dict[str, str] = {}
        prod_host = ""
        backup_file: Path | None = None
        needs_identity = True

        if opts.backup is not None:
            backup_file = input_file(opts.backup, "backup", BACKUP_SUFFIXES)
            needs_identity = backup_file.suffix == ".age"
        else:
            prod_settings = load_settings(dict(os.environ), run_prod.ENV_FILE)
            prod_host = run_prod.prepare("backup", prod_settings)

        identity_file = input_file(opts.identity, "--identity key") if needs_identity else None

        local_settings = load_settings({}, run_local.ENV_FILE)
        local_host = run_local.prepare("fetch_nav", local_settings)
        owner_email = opts.owner_email or _local_owner_email(run_local.ENV_FILE)
        if backup_file is None and identity_file is not None:
            _check_backup_key(prod_settings["BACKUP_AGE_RECIPIENT"], identity_file)
    except (SetupError, JobError) as exc:
        print(f"sync_prod_to_local: {exc}", file=sys.stderr)
        return 2

    source_desc = f"file {backup_file}" if backup_file is not None else f"{prod_host} (production backup)"
    print(f"Source: {source_desc}")
    print(f"Target: {local_host} ({owner_email}, replacing existing rows)")
    if not opts.skip_market_data:
        print(f"After restore: run {', '.join(MARKET_DATA_JOBS)} via tools.run_local")

    if not opts.yes and not _confirm_prompt():
        print("Cancelled.")
        return 1

    try:
        backup_file = _export_or_use_backup(backup_file, prod_settings)

        print("\n[2/4] Starting local Supabase stack...")
        # Quiet: its sign-in steps name the sample user, not the one restored here.
        _run_step(["npm", "run", "db:start", "--", "--quiet"], cwd=WEB_DIR, label="Local Supabase start")

        local_env = _clean_env(local_settings)

        print("\n[3/4] Restoring backup into local Supabase...")
        restore_cmd = [
            sys.executable,
            "-m",
            "tools.restore",
            str(backup_file),
            "--owner-email",
            owner_email,
            "--replace",
            "--yes",
        ]
        if identity_file is not None:
            restore_cmd.extend(["--identity", str(identity_file)])
        _run_step(restore_cmd, cwd=SCRIPTS_DIR, env=local_env, label="Local restore")

        _fetch_market_data(opts.skip_market_data, local_settings)
    except JobError as exc:
        print(f"sync_prod_to_local: {exc}", file=sys.stderr)
        return 1

    print("\nDone! Start the local app:")
    print("  cd web && npm run start:local")
    print(f"Sign in as {owner_email} (magic link in Mailpit: http://127.0.0.1:54324).")
    print("When done, wipe local data with:")
    print("  cd web && npm run db:reset")
    return 0


if __name__ == "__main__":
    sys.exit(main())
