"""Run a job from this machine against the production Supabase project (docs/RUNBOOK.md, "Jobs").

    python -m tools.run_prod fetch_prices          # asks before it starts
    python -m tools.run_prod fetch_nav --yes       # no question (still prints the target)
    python -m tools.run_prod --list

Settings come from `scripts/.env.prod` (git-ignored by `.env.*`; copy `.env.prod.example`),
and the process environment wins over the file. Needs SUPABASE_URL and
SUPABASE_SERVICE_ROLE_KEY; `backup` also needs BACKUP_AGE_RECIPIENT (BACKUP_DIR optional).

The job runs exactly as in GitHub Actions (`python -m jobs.<job>`) and records its run in
`job_runs`, so Settings shows it. Only these jobs, never the pytest suite: the job tests write
market data. Never prints the key, only the project host.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import stat
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Callable

SCRIPTS_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = SCRIPTS_DIR / ".env.prod"
# Map each allowed job name to the exact module argument for subprocess.run.
# Using a dict lookup (instead of f"jobs.{job}") ensures the value passed to
# the subprocess is always a hardcoded literal, satisfying taint analysis.
JOB_MODULES: dict[str, str] = {
    "fetch_nav": "jobs.fetch_nav",
    "fetch_nps_nav": "jobs.fetch_nps_nav",
    "compute_xirr": "jobs.compute_xirr",
    "fetch_prices": "jobs.fetch_prices",
    "fetch_fa_data": "jobs.fetch_fa_data",
    "snapshot": "jobs.snapshot",
    "backup": "jobs.backup",
    "keepalive": "jobs.keepalive",
}
JOBS = tuple(JOB_MODULES.keys())
KEYS = ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "BACKUP_AGE_RECIPIENT", "BACKUP_DIR")
PROJECT_URL = re.compile(r"https://([a-z0-9]+)\.supabase\.co/?")
LOCAL_HOSTS = {"localhost", "127.0.0.1", "0.0.0.0", "::1"}


class SetupError(Exception):
    """A problem with the settings; the message never contains a secret."""


def parse_env_file(text: str, keys: tuple[str, ...] | None = KEYS) -> dict[str, str]:
    """KEY=VALUE lines (optional `export `, quotes and # comments); only the known keys."""
    values: dict[str, str] = {}
    for number, raw in enumerate(text.splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        line = line.removeprefix("export ").strip()
        key, sep, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if not sep or not key:
            raise SetupError(f"{ENV_FILE.name} line {number} is not KEY=VALUE")
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        if keys is None or key in keys:
            values[key] = value
    return values


def load_settings(env: dict[str, str], env_file: Path = ENV_FILE) -> dict[str, str]:
    settings: dict[str, str] = {}
    if env_file.is_file():
        check_private(env_file)
        settings.update(parse_env_file(env_file.read_text(encoding="utf-8")))
    settings.update({k: env[k].strip() for k in KEYS if env.get(k, "").strip()})
    return settings


def check_private(env_file: Path) -> None:
    """The file holds a secret key: it must be yours and closed to other users (chmod 600)."""
    info = env_file.stat()
    if info.st_uid != os.getuid() or info.st_mode & (stat.S_IRWXG | stat.S_IRWXO):
        raise SetupError(
            f"{env_file.name} must be owned by you and closed to other users; run chmod 600 {env_file}"
        )


def project_ref(url: str) -> str:
    """The project's ref. The key is sent to this URL, so nothing but a Supabase project will do."""
    match = PROJECT_URL.fullmatch(url)
    if not match:
        raise SetupError(
            "SUPABASE_URL must be exactly https://<ref>.supabase.co (for the local stack, use tools.run_local)"
        )
    return match[1]


def project_host(url: str) -> str:
    return f"{project_ref(url)}.supabase.co"


def check_service_key(key: str) -> None:
    """A secret key (sb_secret_...) or a legacy JWT whose role is service_role."""
    if key.startswith("sb_secret_"):
        return
    if key.startswith("sb_publishable_"):
        raise SetupError("SUPABASE_SERVICE_ROLE_KEY is the publishable (anon) key, not the secret key")
    if legacy_claims(key).get("role") != "service_role":
        raise SetupError("SUPABASE_SERVICE_ROLE_KEY is not the service role key")


def legacy_claims(key: str) -> dict[str, Any]:
    """What a legacy JWT key says about itself.

    The signature is not checked: that needs the project's JWT secret, which is more powerful than
    the key and does not belong on this machine. Supabase checks it on every request.
    """
    parts = key.split(".")
    try:
        if len(parts) != 3:
            raise ValueError
        payload = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
    except ValueError:
        raise SetupError("SUPABASE_SERVICE_ROLE_KEY is not a Supabase secret key") from None
    return payload if isinstance(payload, dict) else {}


def check_key_project(key: str, ref: str) -> None:
    """A legacy key names its project and expiry; sb_secret_ keys do not, so Supabase checks those."""
    if key.startswith("sb_secret_"):
        return
    claims = legacy_claims(key)
    if claims.get("ref") != ref:
        raise SetupError("SUPABASE_SERVICE_ROLE_KEY is for another project than SUPABASE_URL")
    expires = claims.get("exp")
    if not isinstance(expires, (int, float)) or expires <= time.time():
        raise SetupError("SUPABASE_SERVICE_ROLE_KEY has expired")


def prepare_job(
    job: str,
    settings: dict[str, str],
    host_fn: Callable[[str], str],
    env_file: Path,
) -> str:
    """Checks the settings for `job` and returns the host to show."""
    missing = [k for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY") if not settings.get(k)]
    if job == "backup" and not settings.get("BACKUP_AGE_RECIPIENT"):
        missing.append("BACKUP_AGE_RECIPIENT")
    if missing:
        raise SetupError(f"Missing {', '.join(missing)} (set them in {env_file} or the environment)")
    host = host_fn(settings["SUPABASE_URL"])
    check_service_key(settings["SUPABASE_SERVICE_ROLE_KEY"])
    return host


def run_job_cli(
    prog: str,
    doc: str | None,
    target_label: str,
    load_fn: Callable[[], dict[str, str]],
    prepare_fn: Callable[[str, dict[str, str]], str],
    argv: list[str] | None = None,
) -> int:
    """Shared CLI entrypoint for running a job against local or production Supabase."""
    name = prog.rsplit(".", 1)[-1]
    parser = argparse.ArgumentParser(prog=f"python -m {prog}", description=(doc or "").split("\n")[0])
    parser.add_argument("job", nargs="?", choices=JOBS, help="the job to run")
    parser.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    parser.add_argument("--list", action="store_true", help="list the jobs and exit")
    args = parser.parse_args(argv)
    if args.list or not args.job:
        print("\n".join(JOBS))
        return 0 if args.list else 2

    # Defence-in-depth: argparse already checks choices, but validate against
    # the allowlist explicitly so static analysers see that the value passed to
    # subprocess.run is bounded to a known set.
    job: str = args.job
    if job not in JOBS:
        print(f"{name}: unknown job {job!r}", file=sys.stderr)
        return 2

    try:
        settings = load_fn()
        host = prepare_fn(job, settings)
    except SetupError as e:
        print(f"{name}: {e}", file=sys.stderr)
        return 2

    print(f"Job {job} → {host} ({target_label})")
    if not args.yes:
        try:
            answer = input("Run it? [y/N] ").strip().lower()
        except EOFError:
            answer = ""
        if answer not in ("y", "yes"):
            print("Not run.")
            return 1

    module = JOB_MODULES[job]
    env = {**os.environ, **settings}
    # The job prints its own "ok {summary}" or "failed: ..." line.
    return subprocess.run([sys.executable, "-m", module], cwd=SCRIPTS_DIR, env=env, check=False).returncode


def prepare(job: str, settings: dict[str, str]) -> str:
    """Checks the settings for `job`; returns the project host to show."""
    host = prepare_job(job, settings, project_host, ENV_FILE)
    check_key_project(settings["SUPABASE_SERVICE_ROLE_KEY"], project_ref(settings["SUPABASE_URL"]))
    return host


def main(argv: list[str] | None = None) -> int:
    return run_job_cli(
        "tools.run_prod",
        __doc__,
        "production",
        lambda: load_settings(dict(os.environ)),
        prepare,
        argv,
    )


if __name__ == "__main__":
    sys.exit(main())
