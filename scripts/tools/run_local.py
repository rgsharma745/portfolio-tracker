"""Run a job from this machine against the local Supabase stack.

    python -m tools.run_local fetch_prices          # asks before it starts
    python -m tools.run_local fetch_nav --yes       # no question (still prints the target)
    python -m tools.run_local --list

Settings come from `scripts/.env.local` (git-ignored by `.env.*`; copy `.env.local.example`),
and the process environment wins over the file. Needs SUPABASE_URL (localhost/127.0.0.1) and
SUPABASE_SERVICE_ROLE_KEY; `backup` also needs BACKUP_AGE_RECIPIENT (BACKUP_DIR optional).
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from urllib.parse import urlparse

from tools.run_prod import (
    JOB_MODULES,
    JOBS,
    LOCAL_HOSTS,
    SCRIPTS_DIR,
    SetupError,
    check_service_key,
    load_settings,
)

ENV_FILE = SCRIPTS_DIR / ".env.local"


def local_host(url: str) -> str:
    """Checks that SUPABASE_URL points at the local stack and returns host:port."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.hostname not in LOCAL_HOSTS:
        raise SetupError(f"SUPABASE_URL must point at the local stack (http://127.0.0.1:54321), got {url!r}")
    return parsed.netloc


def prepare(job: str, settings: dict[str, str]) -> str:
    """Checks the settings for `job`; returns the local host to show."""
    missing = [k for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY") if not settings.get(k)]
    if job == "backup" and not settings.get("BACKUP_AGE_RECIPIENT"):
        missing.append("BACKUP_AGE_RECIPIENT")
    if missing:
        raise SetupError(f"Missing {', '.join(missing)} (set them in {ENV_FILE} or the environment)")
    host = local_host(settings["SUPABASE_URL"])
    check_service_key(settings["SUPABASE_SERVICE_ROLE_KEY"])
    return host


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m tools.run_local", description=__doc__.split("\n")[0])
    parser.add_argument("job", nargs="?", choices=JOBS, help="the job to run")
    parser.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    parser.add_argument("--list", action="store_true", help="list the jobs and exit")
    args = parser.parse_args(argv)
    if args.list or not args.job:
        print("\n".join(JOBS))
        return 0 if args.list else 2

    job: str = args.job
    if job not in JOBS:
        print(f"run_local: unknown job {job!r}", file=sys.stderr)
        return 2

    try:
        file_settings = load_settings({}, ENV_FILE)
        env_settings = load_settings(dict(os.environ), ENV_FILE)
        # .env.local wins over a stale SUPABASE_URL/key exported in the shell.
        settings = {**env_settings, **file_settings}
        host = prepare(job, settings)
    except SetupError as e:
        print(f"run_local: {e}", file=sys.stderr)
        return 2

    print(f"Job {job} → {host} (local)")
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
    return subprocess.run([sys.executable, "-m", module], cwd=SCRIPTS_DIR, env=env, check=False).returncode


if __name__ == "__main__":
    sys.exit(main())
