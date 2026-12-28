"""Unit tests for tools.sync_prod_to_local (subprocesses mocked; never touches prod or Docker)."""

from __future__ import annotations

import subprocess
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from tools import run_local, run_prod, sync_prod_to_local

PROD_URL = "https://abcdefgh.supabase.co"
PROD_KEY = "sb_secret_prod"
LOCAL_URL = "http://127.0.0.1:54321"
LOCAL_KEY = "sb_secret_local"


@pytest.fixture(autouse=True)
def env_local(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """An absent .env.local, so no test reads the developer's own file."""
    path = tmp_path / ".env.local"
    monkeypatch.setattr(run_local, "ENV_FILE", path)
    return path


def _prod_settings(backup_dir: Path) -> dict[str, str]:
    return {
        "SUPABASE_URL": PROD_URL,
        "SUPABASE_SERVICE_ROLE_KEY": PROD_KEY,
        "BACKUP_AGE_RECIPIENT": "age1examplepublickey",
        "BACKUP_DIR": str(backup_dir),
    }


def _local_settings() -> dict[str, str]:
    return {
        "SUPABASE_URL": LOCAL_URL,
        "SUPABASE_SERVICE_ROLE_KEY": LOCAL_KEY,
    }


def _mock_settings(
    monkeypatch: pytest.MonkeyPatch,
    prod: dict[str, str],
    local: dict[str, str],
) -> None:
    def fake_load(env: dict[str, str], env_file: Path = run_prod.ENV_FILE) -> dict[str, str]:
        return local if env_file == run_local.ENV_FILE else prod

    monkeypatch.setattr(sync_prod_to_local, "load_settings", fake_load)


def test_missing_settings_or_identity_fails_fast(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    _mock_settings(monkeypatch, {}, _local_settings())
    assert sync_prod_to_local.main(["--identity", str(tmp_path / "missing.txt"), "--yes"]) == 2
    assert "Missing" in capsys.readouterr().err

    _mock_settings(monkeypatch, _prod_settings(tmp_path), _local_settings())
    assert sync_prod_to_local.main(["--identity", str(tmp_path / "missing.txt"), "--yes"]) == 2
    assert "--identity key" in capsys.readouterr().err

    key_file = tmp_path / "key.txt"
    key_file.write_text("AGE-SECRET-KEY-1EXAMPLE")
    _mock_settings(monkeypatch, _prod_settings(tmp_path), {})
    assert sync_prod_to_local.main(["--identity", str(key_file), "--yes"]) == 2
    assert ".env.local" in capsys.readouterr().err


def test_confirmation_can_cancel(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    key_file = tmp_path / "key.txt"
    key_file.write_text("AGE-SECRET-KEY-1EXAMPLE")
    _mock_settings(monkeypatch, _prod_settings(tmp_path), _local_settings())
    monkeypatch.setattr("builtins.input", lambda prompt: "n")

    called: list[list[str]] = []
    monkeypatch.setattr(
        sync_prod_to_local.subprocess,
        "run",
        lambda cmd, **kw: called.append(cmd) or subprocess.CompletedProcess(cmd, 0),
    )

    assert sync_prod_to_local.main(["--identity", str(key_file)]) == 1
    assert called == []


def test_full_sync_uses_env_local_and_run_local(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    key_file = tmp_path / "key.txt"
    key_file.write_text("AGE-SECRET-KEY-1EXAMPLE")
    backup_dir = tmp_path / "backups"
    backup_dir.mkdir()
    monkeypatch.setattr(sync_prod_to_local, "today_ist", lambda: date(2026, 12, 8))
    _mock_settings(monkeypatch, _prod_settings(backup_dir), _local_settings())

    calls: list[tuple[list[str], dict[str, str] | None]] = []

    def fake_run(cmd: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        calls.append((cmd, kwargs.get("env")))
        if cmd[:3] == [sync_prod_to_local.sys.executable, "-m", "jobs.backup"]:
            (backup_dir / "backup-2026-12-08.json.age").write_bytes(b"encrypted")
        return subprocess.CompletedProcess(cmd, 0)

    monkeypatch.setattr(sync_prod_to_local.subprocess, "run", fake_run)
    cleared: list[dict[str, str]] = []
    monkeypatch.setattr(sync_prod_to_local, "_clear_seeded_fx", cleared.append)

    rc = sync_prod_to_local.main(["--identity", str(key_file), "--yes"])
    assert rc == 0
    assert cleared == [_local_settings()]

    assert calls[0][0][1:] == ["-m", "jobs.backup"]
    assert calls[0][1] is not None
    assert calls[0][1]["SUPABASE_URL"] == PROD_URL
    assert calls[0][1]["SUPABASE_SERVICE_ROLE_KEY"] == PROD_KEY

    assert calls[1][0] == ["npm", "run", "db:start", "--", "--quiet"]

    assert calls[2][0][1:3] == ["-m", "tools.restore"]
    assert calls[2][1] is not None
    assert calls[2][1]["SUPABASE_URL"] == LOCAL_URL
    assert calls[2][1]["SUPABASE_SERVICE_ROLE_KEY"] == LOCAL_KEY
    assert "BACKUP_AGE_RECIPIENT" not in calls[2][1]

    run_local_calls = [cmd[1:] for cmd, _ in calls[3:]]
    assert run_local_calls == [
        ["-m", "tools.run_local", "fetch_nav", "--yes"],
        ["-m", "tools.run_local", "fetch_nps_nav", "--yes"],
        ["-m", "tools.run_local", "fetch_prices", "--yes"],
        ["-m", "tools.run_local", "fetch_fa_data", "--yes"],
        ["-m", "tools.run_local", "compute_xirr", "--yes"],
    ]

    out = capsys.readouterr().out
    assert PROD_KEY not in out
    assert LOCAL_KEY not in out
    assert "npm run start:local" in out


def test_existing_json_backup_and_skip_market_data(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    backup_file = tmp_path / "backup.json"
    backup_file.write_text('{"tables": {}}')
    _mock_settings(monkeypatch, {}, _local_settings())

    calls: list[list[str]] = []

    def fake_run(cmd: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        calls.append(cmd)
        return subprocess.CompletedProcess(cmd, 0)

    monkeypatch.setattr(sync_prod_to_local.subprocess, "run", fake_run)

    rc = sync_prod_to_local.main(["--backup", str(backup_file), "--skip-market-data", "--yes"])
    assert rc == 0
    assert calls[0] == ["npm", "run", "db:start", "--", "--quiet"]
    assert calls[1][:3] == [sync_prod_to_local.sys.executable, "-m", "tools.restore"]
    assert "--identity" not in calls[1]
    assert len(calls) == 2


@pytest.mark.parametrize(("env_text", "args", "expected"), [
    (None, [], "test@portfolio-tracker.com"),
    ("LOCAL_OWNER_EMAIL=\n", [], "test@portfolio-tracker.com"),
    ("LOCAL_OWNER_EMAIL=me@example.com\n", [], "me@example.com"),
    ("LOCAL_OWNER_EMAIL=me@example.com\n", ["--owner-email", "other@example.com"], "other@example.com"),
])
def test_owner_email_comes_from_the_option_then_env_local(
    env_text: str | None,
    args: list[str],
    expected: str,
    tmp_path: Path,
    env_local: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    if env_text is not None:
        env_local.write_text(env_text)
    backup_file = tmp_path / "backup.json"
    backup_file.write_text('{"tables": {}}')
    _mock_settings(monkeypatch, {}, _local_settings())
    calls: list[list[str]] = []
    monkeypatch.setattr(
        sync_prod_to_local.subprocess,
        "run",
        lambda cmd, **kw: calls.append(cmd) or subprocess.CompletedProcess(cmd, 0),
    )

    assert sync_prod_to_local.main(["--backup", str(backup_file), "--skip-market-data", "--yes", *args]) == 0
    restore = calls[1]
    assert restore[restore.index("--owner-email") + 1] == expected
    assert f"({expected}, replacing" in capsys.readouterr().out


def test_refuses_non_local_url_in_env_local(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    backup_file = tmp_path / "backup.json"
    backup_file.write_text('{"tables": {}}')
    _mock_settings(monkeypatch, {}, {"SUPABASE_URL": PROD_URL, "SUPABASE_SERVICE_ROLE_KEY": LOCAL_KEY})

    assert sync_prod_to_local.main(["--backup", str(backup_file), "--yes"]) == 2
    assert "local stack" in capsys.readouterr().err


def test_clear_seeded_fx_deletes_usdinr(monkeypatch: pytest.MonkeyPatch) -> None:
    deleted: list[tuple[str, dict[str, str]]] = []

    class FakeDb:
        def __init__(self, url: str, key: str) -> None:
            assert url == LOCAL_URL
            assert key == LOCAL_KEY

        def delete(self, table: str, **filters: str) -> Any:
            deleted.append((table, filters))
            return type("Resp", (), {"status_code": 204})()

    monkeypatch.setattr(sync_prod_to_local, "SupabaseRest", FakeDb)
    sync_prod_to_local._clear_seeded_fx(_local_settings())
    assert deleted == [("fx_latest", {"pair": "eq.USDINR"})]
