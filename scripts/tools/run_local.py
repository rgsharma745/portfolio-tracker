"""Run a job from this machine against the local Supabase stack.

    python -m tools.run_local fetch_prices          # asks before it starts
    python -m tools.run_local fetch_nav --yes       # no question (still prints the target)
    python -m tools.run_local --list

Settings come from `scripts/.env.local` (git-ignored by `.env.*`; copy `.env.local.example`),
and the process environment wins over the file. Needs SUPABASE_URL (localhost/127.0.0.1) and
SUPABASE_SERVICE_ROLE_KEY; `backup` also needs BACKUP_AGE_RECIPIENT (BACKUP_DIR optional).
"""

from __future__ import annotations

import os
import subprocess
import sys
from urllib.parse import urlparse

from tools.run_prod import (
    LOCAL_HOSTS,
    SCRIPTS_DIR,
    SetupError,
    load_settings,
    prepare_job,
    run_job_cli,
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
    return prepare_job(job, settings, local_host, ENV_FILE)


def _load_local_settings() -> dict[str, str]:
    file_settings = load_settings({}, ENV_FILE)
    env_settings = load_settings(dict(os.environ), ENV_FILE)
    # .env.local wins over a stale SUPABASE_URL/key exported in the shell.
    return {**env_settings, **file_settings}


def main(argv: list[str] | None = None) -> int:
    return run_job_cli("tools.run_local", __doc__, "local", _load_local_settings, prepare, argv)


if __name__ == "__main__":
    sys.exit(main())
