"""The size limit on downloads (lib/http.py), against a throwaway local server."""

from __future__ import annotations

import gzip
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

import pytest
import requests

from lib import http

LIMIT = 200_000
BODIES = {
    "/small": b"a" * LIMIT,
    "/large": b"a" * (LIMIT + 1),
    "/gzip": gzip.compress(b"a" * (LIMIT + 1)),  # a few hundred bytes on the wire
}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path == "/redirect":
            self.send_response(302)
            self.send_header("Location", "/large")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        body = BODIES[self.path]
        self.send_response(200)
        if self.path == "/gzip":
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except ConnectionError:
            pass  # the client hung up at the limit

    def log_message(self, *args: object) -> None:
        pass


@pytest.fixture
def url(monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    monkeypatch.setattr(http, "MAX_RESPONSE_BYTES", LIMIT)
    server = HTTPServer(("127.0.0.1", 0), Handler)
    Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


def test_reads_a_body_up_to_the_limit(url: str) -> None:
    resp = http.get(http.session(), f"{url}/small")
    assert resp.content == BODIES["/small"]
    assert resp.text == "a" * LIMIT


@pytest.mark.parametrize("path", ["/large", "/gzip", "/redirect"])
def test_stops_a_body_past_the_limit(url: str, path: str) -> None:
    session = http.session()
    with pytest.raises(http.ResponseTooLarge):
        session.get(f"{url}{path}", timeout=http.TIMEOUT)
    assert issubclass(http.ResponseTooLarge, requests.RequestException)
