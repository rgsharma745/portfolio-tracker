"""Reading downloaded ZIP files without trusting their headers."""

from __future__ import annotations

import zipfile

CHUNK_BYTES = 64 * 1024


def read_member(
    archive: zipfile.ZipFile,
    member: str | zipfile.ZipInfo,
    limit: int,
    pwd: bytes | None = None,
) -> bytes:
    """
    Decompresses one member, stopping as soon as it passes `limit` bytes. The size in the
    ZIP's central directory is written by whoever made the file, so it is not trusted:
    the data is counted as it is decompressed. Raises `zipfile.BadZipFile` past the limit.
    """
    data = bytearray()
    with archive.open(member, pwd=pwd) as stream:
        while chunk := stream.read(CHUNK_BYTES):
            data.extend(chunk)
            if len(data) > limit:
                raise zipfile.BadZipFile(f"ZIP member is larger than {limit} bytes")
    return bytes(data)
