"""Bounded reads from downloaded ZIP files."""

from __future__ import annotations

import io
import zipfile

import pytest

from lib.archive import read_member


def _zip(data: bytes) -> zipfile.ZipFile:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("sample.csv", data)
    return zipfile.ZipFile(io.BytesIO(buf.getvalue()))


def test_reads_a_member_within_the_limit() -> None:
    assert read_member(_zip(b"a,b\n1,2\n"), "sample.csv", limit=8) == b"a,b\n1,2\n"


def test_stops_once_a_member_passes_the_limit() -> None:
    archive = _zip(b"0" * 1_000_000)
    with pytest.raises(zipfile.BadZipFile, match="larger than 1000 bytes"):
        read_member(archive, "sample.csv", limit=1000)
