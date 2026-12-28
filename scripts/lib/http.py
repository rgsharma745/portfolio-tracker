"""HTTP for the market-data providers: timeouts, retries, and an honest User-Agent.

The jobs identify themselves as what they are; they never pose as a browser or try to get
around a site's bot checks. A source that refuses scripted access is simply not used.
Responses are read up to a size limit, so a broken or hostile source cannot exhaust memory.
"""

from __future__ import annotations

from typing import Any

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

USER_AGENT = "portfolio-tracker-jobs/1.0 (personal portfolio tracker; scheduled daily job)"
CONNECT_TIMEOUT_SECONDS = 3
TIMEOUT_SECONDS = 25
TIMEOUT = (CONNECT_TIMEOUT_SECONDS, TIMEOUT_SECONDS)
# The largest file (AMFI's NAV list) is a few MB; anything near this is not market data.
MAX_RESPONSE_BYTES = 32 * 1024 * 1024
CHUNK_BYTES = 64 * 1024


class ResponseTooLarge(requests.RequestException):
    """The body passed MAX_RESPONSE_BYTES. Handled like any other failed download."""


class LimitedAdapter(HTTPAdapter):
    """Reads each body here, redirects included, and stops once it passes the limit.

    The bytes are counted after gzip is undone. Content-Length is not trusted for this.
    """

    def send(self, request: requests.PreparedRequest, *args: Any, **kwargs: Any) -> requests.Response:
        resp = super().send(request, *args, **kwargs)
        body = bytearray()
        for chunk in resp.iter_content(CHUNK_BYTES):
            body.extend(chunk)
            if len(body) > MAX_RESPONSE_BYTES:
                resp.close()
                raise ResponseTooLarge(f"Response is larger than {MAX_RESPONSE_BYTES} bytes", response=resp)
        resp._content = bytes(body)  # what Response.content itself fills in
        return resp


def session() -> requests.Session:
    retry = Retry(
        total=2,
        backoff_factor=1,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=("GET",),
        respect_retry_after_header=False,
    )
    s = requests.Session()
    s.headers["User-Agent"] = USER_AGENT
    adapter = LimitedAdapter(max_retries=retry, pool_connections=10, pool_maxsize=10)
    for scheme in ("https://", "http://"):  # http too: a redirect must not skip the limit
        s.mount(scheme, adapter)
    return s


def get(http: requests.Session, url: str, **params: str) -> requests.Response:
    """GET with the standard timeout; raises for 4xx/5xx."""
    resp = http.get(url, params=params or None, timeout=TIMEOUT)
    resp.raise_for_status()
    return resp
