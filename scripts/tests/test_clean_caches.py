"""Choosing and deleting GitHub Actions caches; `gh` is always faked."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest

from tools import clean_caches
from tools.clean_caches import MAIN_REF, OTHER_REF, REPLACED, UNUSED, Cache, GhError, choose

NOW = datetime(2026, 1, 31, tzinfo=timezone.utc)
HASH_A, HASH_B = "a" * 64, "b" * 64
SHA_A, SHA_B = "a" * 40, "b" * 40


def cache(id: int, key: str, created: float, used: float | None = None, ref: str = MAIN_REF,
          version: str = "v1") -> Cache:
    """`created` and `used` are days before NOW."""
    return Cache(id=id, key=key, ref=ref, version=version, size=1_000_000,
                 created=NOW - timedelta(days=created),
                 last_used=NOW - timedelta(days=created if used is None else used))


def ids(caches: list[Cache], days: int = 5) -> dict[str, list[int]]:
    return {reason: [c.id for c in group] for reason, group in choose(caches, NOW, days).items()}


@pytest.mark.parametrize("ref", ["refs/pull/7/merge", "refs/heads/feature", "refs/heads/main-2", "refs/tags/v1"])
def test_every_other_ref_is_deleted_even_when_fresh(ref: str) -> None:
    assert ids([cache(1, "npm-x", 0, ref=ref), cache(2, "npm-x", 0)]) == {OTHER_REF: [1]}


@pytest.mark.parametrize(("old", "new"), [
    (f"npm-{HASH_A}", f"npm-{HASH_B}"),
    (f"codeql-javascript-2.27.7-{SHA_A}-111-1", f"codeql-javascript-2.27.7-{SHA_B}-222-1"),
    ("sonar-Linux-2026-W04", "sonar-Linux-2026-W05"),
])
def test_a_newer_cache_replaces_an_older_one(old: str, new: str) -> None:
    assert ids([cache(1, old, 2), cache(2, new, 1)]) == {REPLACED: [1]}


def test_an_older_cache_still_being_read_is_kept() -> None:
    assert ids([cache(1, f"npm-{HASH_A}", 3, used=0.5), cache(2, f"npm-{HASH_B}", 1)]) == {}


def test_different_kinds_do_not_replace_each_other() -> None:
    assert ids([
        cache(1, f"codeql-python-{SHA_A}-1-1", 2),
        cache(2, f"codeql-javascript-{SHA_A}-1-1", 1),
        cache(3, "playwright-1.66.1-chromium", 2),
        cache(4, "playwright-1.66.1-webkit", 1),
        cache(5, f"npm-{HASH_A}", 2, version="v1"),
        cache(6, f"npm-{HASH_B}", 1, version="v2"),
    ]) == {}


def test_a_pull_request_cache_does_not_replace_one_on_main() -> None:
    assert ids([cache(1, f"npm-{HASH_A}", 2), cache(2, f"npm-{HASH_B}", 1, ref="refs/pull/7/merge")]) == {
        OTHER_REF: [2]
    }


def test_a_cache_unused_for_the_given_days_is_deleted() -> None:
    caches = [cache(1, "browser-a", 9, used=4), cache(2, "browser-b", 9, used=6)]
    assert ids(caches) == {UNUSED: [2]}
    assert ids(caches, days=3) == {UNUSED: [1, 2]}


class FakeGh:
    def __init__(self, fail: str | None = None) -> None:
        self.deleted: list[str] = []
        self.fail = fail

    def __call__(self, *args: str) -> str:
        if args[:2] == ("cache", "list"):
            row: dict[str, Any] = {"version": "v1", "sizeInBytes": 5, "createdAt": "2026-01-01T00:00:00Z",
                                   "lastAccessedAt": "2026-01-01T00:00:00.123Z"}
            return json.dumps([{**row, "id": i, "key": f"k{i}", "ref": "refs/pull/7/merge"} for i in (1, 2)])
        assert args[:2] == ("cache", "delete")
        if args[2] == self.fail:
            raise GhError("refused")
        self.deleted.append(args[2])
        return ""


@pytest.fixture
def gh(monkeypatch: pytest.MonkeyPatch) -> FakeGh:
    fake = FakeGh()
    monkeypatch.setattr(clean_caches, "run_gh", fake)
    return fake


def test_preview_deletes_nothing(gh: FakeGh, capsys: pytest.CaptureFixture[str]) -> None:
    assert clean_caches.main([]) == 0
    assert gh.deleted == []
    assert "Preview only" in capsys.readouterr().out


@pytest.mark.parametrize(("answer", "code", "deleted"), [("y", 0, ["1", "2"]), ("", 1, [])])
def test_apply_asks_first(gh: FakeGh, monkeypatch: pytest.MonkeyPatch, answer: str, code: int,
                          deleted: list[str]) -> None:
    monkeypatch.setattr("builtins.input", lambda _: answer)
    assert clean_caches.main(["--apply"]) == code
    assert gh.deleted == deleted


def test_a_failed_delete_does_not_stop_the_rest(gh: FakeGh) -> None:
    gh.fail = "1"
    assert clean_caches.main(["--apply", "--yes"]) == 1
    assert gh.deleted == ["2"]


def test_missing_gh_is_reported(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    def missing(*_: Any, **__: Any) -> None:
        raise FileNotFoundError

    monkeypatch.setattr(clean_caches.subprocess, "run", missing)
    assert clean_caches.main([]) == 2
    assert "not installed" in capsys.readouterr().err


def test_days_must_be_positive() -> None:
    with pytest.raises(SystemExit):
        clean_caches.main(["--days", "0"])
