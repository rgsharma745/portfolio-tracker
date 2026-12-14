"""The run_local helper: settings, localhost check and confirmation (never runs a real job)."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

import pytest

from tools import run_local
from tools.run_local import local_host, prepare
from tools.run_prod import SetupError

LOCAL_URL = "http://127.0.0.1:54321"


def test_local_host_requires_localhost() -> None:
    assert local_host(LOCAL_URL) == "127.0.0.1:54321"
    assert local_host("http://localhost:54321") == "localhost:54321"
    for bad in ("https://abcdefgh.supabase.co", "ftp://127.0.0.1:54321", "127.0.0.1:54321"):
        with pytest.raises(SetupError):
            local_host(bad)


def test_prepare_lists_what_is_missing() -> None:
    with pytest.raises(SetupError, match="SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY"):
        prepare("fetch_prices", {})
    good = {"SUPABASE_URL": LOCAL_URL, "SUPABASE_SERVICE_ROLE_KEY": "sb_secret_local"}
    assert prepare("fetch_prices", good) == "127.0.0.1:54321"
    with pytest.raises(SetupError, match="BACKUP_AGE_RECIPIENT"):
        prepare("backup", good)


@pytest.fixture
def configured(monkeypatch: pytest.MonkeyPatch) -> list[list[str]]:
    monkeypatch.setattr(
        run_local,
        "load_settings",
        lambda env, env_file=run_local.ENV_FILE: {"SUPABASE_URL": LOCAL_URL, "SUPABASE_SERVICE_ROLE_KEY": "sb_secret_local"},
    )
    calls: list[list[str]] = []

    def fake_run(cmd: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        assert kwargs["env"]["SUPABASE_SERVICE_ROLE_KEY"] == "sb_secret_local"
        calls.append(cmd)
        return subprocess.CompletedProcess(cmd, 0)

    monkeypatch.setattr(run_local.subprocess, "run", fake_run)
    return calls


def test_main_asks_first_and_runs_the_job(
    configured: list[list[str]],
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr("builtins.input", lambda prompt: "n")
    assert run_local.main(["fetch_prices"]) == 1
    assert configured == []
    monkeypatch.setattr("builtins.input", lambda prompt: "y")
    assert run_local.main(["fetch_prices"]) == 0
    assert configured[0][1:] == ["-m", "jobs.fetch_prices"]
    assert run_local.main(["snapshot", "--yes"]) == 0
    out = capsys.readouterr().out
    assert "127.0.0.1:54321 (local)" in out
    assert "sb_secret_local" not in out


def test_main_reports_bad_settings_without_running(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(run_local, "load_settings", lambda env, env_file=run_local.ENV_FILE: {})
    assert run_local.main(["fetch_nav", "--yes"]) == 2
    assert "Missing" in capsys.readouterr().err
    assert run_local.main(["--list"]) == 0


def test_env_local_wins_over_stale_shell_env(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://abcdefgh.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_prod")
    monkeypatch.setattr(
        run_local,
        "load_settings",
        lambda env, env_file=run_local.ENV_FILE: (
            {"SUPABASE_URL": LOCAL_URL, "SUPABASE_SERVICE_ROLE_KEY": "sb_secret_local"}
            if not env
            else {"SUPABASE_URL": "https://abcdefgh.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "sb_secret_prod"}
        ),
    )
    seen_env: list[dict[str, str]] = []
    monkeypatch.setattr(
        run_local.subprocess,
        "run",
        lambda cmd, **kw: seen_env.append(kw["env"]) or subprocess.CompletedProcess(cmd, 0),
    )
    assert run_local.main(["fetch_nav", "--yes"]) == 0
    assert seen_env[0]["SUPABASE_URL"] == LOCAL_URL
    assert seen_env[0]["SUPABASE_SERVICE_ROLE_KEY"] == "sb_secret_local"
