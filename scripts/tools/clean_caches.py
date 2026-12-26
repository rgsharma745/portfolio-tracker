"""Delete GitHub Actions caches that CI no longer needs (docs/RUNBOOK.md, "Everyday tasks").

    python -m tools.clean_caches                 # preview, deletes nothing
    python -m tools.clean_caches --apply         # asks, then deletes
    python -m tools.clean_caches --apply --yes   # no question
    python -m tools.clean_caches --days 3        # on main, unused for 3 days instead of 5

A cache is deleted when any of these is true:
- it belongs to another ref than main (a branch, a pull request or a tag);
- it is on main and a newer cache of the same kind replaced it, and nothing has read it since;
- it is on main and nothing has read it for `--days` days.

Uses the GitHub CLI (`gh`) and its sign-in. Safe to re-run: a workflow that misses a deleted
cache downloads its files again and saves a new one.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from tools.run_prod import SCRIPTS_DIR

MAIN_REF = "refs/heads/main"
# GitHub itself removes a cache after 7 days without a read, so a higher value finds nothing.
DEFAULT_DAYS = 5
LIST_LIMIT = 10_000
GH_TIMEOUT_SECONDS = 60
OTHER_REF = "not on main"
REPLACED = "replaced by a newer cache"
UNUSED = "not used recently"
# The part of a key that changes with its content: a file hash or commit (and what follows it),
# or the ISO week at the end of the SonarQube key.
CHANGING_PART = re.compile(r"[0-9a-f]{40,64}.*$|\d{4}-W\d{2}$")


class GhError(Exception):
    """The GitHub CLI is missing or refused the request."""


@dataclass(frozen=True)
class Cache:
    id: int
    key: str
    ref: str
    version: str
    size: int
    created: datetime
    last_used: datetime

    @property
    def kind(self) -> tuple[str, str]:
        """Caches of one kind replace each other; the version stands for the cached paths."""
        return CHANGING_PART.sub("", self.key), self.version


def run_gh(*args: str) -> str:
    try:
        result = subprocess.run(
            ["gh", *args], cwd=SCRIPTS_DIR, capture_output=True, text=True,
            timeout=GH_TIMEOUT_SECONDS, check=False,
        )
    except FileNotFoundError:
        raise GhError("the GitHub CLI (gh) is not installed") from None
    except subprocess.TimeoutExpired:
        raise GhError("GitHub did not answer in time") from None
    if result.returncode != 0:
        raise GhError(result.stderr.strip() or f"gh stopped with code {result.returncode}")
    return result.stdout


def list_caches() -> list[Cache]:
    fields = "id,key,ref,version,sizeInBytes,createdAt,lastAccessedAt"
    rows = json.loads(run_gh("cache", "list", "--limit", str(LIST_LIMIT), "--json", fields))
    return [
        Cache(
            id=row["id"], key=row["key"], ref=row["ref"], version=row["version"],
            size=row["sizeInBytes"],
            created=datetime.fromisoformat(row["createdAt"]),
            last_used=datetime.fromisoformat(row["lastAccessedAt"]),
        )
        for row in rows
    ]


def choose(caches: list[Cache], now: datetime, days: int) -> dict[str, list[Cache]]:
    """The caches to delete, grouped by reason; each cache appears once."""
    newest: dict[tuple[str, str], datetime] = {}
    for cache in caches:
        if cache.ref == MAIN_REF:
            newest[cache.kind] = max(cache.created, newest.get(cache.kind, cache.created))

    cutoff = now - timedelta(days=days)
    chosen: dict[str, list[Cache]] = defaultdict(list)
    for cache in caches:
        if cache.ref != MAIN_REF:
            chosen[OTHER_REF].append(cache)
        elif max(cache.created, cache.last_used) < newest[cache.kind]:
            chosen[REPLACED].append(cache)
        elif cache.last_used < cutoff:
            chosen[UNUSED].append(cache)
    return dict(chosen)


def megabytes(caches: list[Cache]) -> str:
    return f"{sum(c.size for c in caches) / 1_000_000:,.0f} MB"


def print_plan(caches: list[Cache], chosen: dict[str, list[Cache]]) -> None:
    for reason, group in chosen.items():
        print(f"\n{reason}: {len(group)} caches, {megabytes(group)}")
        for cache in sorted(group, key=lambda c: (c.ref, c.key)):
            ref = cache.ref.removeprefix("refs/")
            print(f"  {ref}  {cache.key}  {megabytes([cache])}  last used {cache.last_used:%Y-%m-%d}")
    going = [c for group in chosen.values() for c in group]
    kept = [c for c in caches if c not in going]
    print(f"\nDelete {len(going)} of {len(caches)} caches ({megabytes(going)}); "
          f"keep {len(kept)} ({megabytes(kept)}).")


def confirmed() -> bool:
    try:
        return input("Delete them? [y/N] ").strip().lower() in ("y", "yes")
    except EOFError:
        return False


def delete_all(caches: list[Cache]) -> int:
    """Deletes each cache by id, carrying on after a failure; returns the number of failures."""
    failures = 0
    for cache in caches:
        try:
            run_gh("cache", "delete", str(cache.id))
        except GhError as e:
            failures += 1
            print(f"clean_caches: could not delete {cache.key}: {e}", file=sys.stderr)
    print(f"Deleted {len(caches) - failures} caches.")
    return failures


def positive_int(text: str) -> int:
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError("must be 1 or more")
    return value


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m tools.clean_caches", description=(__doc__ or "").split("\n")[0]
    )
    parser.add_argument("--days", type=positive_int, default=DEFAULT_DAYS,
                        help=f"on main, delete caches unused for this many days (default {DEFAULT_DAYS})")
    parser.add_argument("--apply", action="store_true", help="delete the caches (default: preview)")
    parser.add_argument("--yes", action="store_true", help="with --apply, do not ask for confirmation")
    args = parser.parse_args(argv)

    try:
        caches = list_caches()
    except GhError as e:
        print(f"clean_caches: {e}", file=sys.stderr)
        return 2

    chosen = choose(caches, datetime.now(timezone.utc), args.days)
    if not chosen:
        print(f"Nothing to delete ({len(caches)} caches).")
        return 0
    print_plan(caches, chosen)
    if not args.apply:
        print("Preview only. Add --apply to delete them.")
        return 0
    if not args.yes and not confirmed():
        print("Nothing deleted.")
        return 1
    return 1 if delete_all([c for group in chosen.values() for c in group]) else 0


if __name__ == "__main__":
    sys.exit(main())
