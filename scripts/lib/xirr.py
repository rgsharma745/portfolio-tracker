"""XIRR solver matching web/src/app/core/calc/xirr.ts (Actual/365, Newton + bisection)."""

from __future__ import annotations

from collections.abc import Callable
import math
from collections.abc import Sequence
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

TOLERANCE = 1e-7
MAX_NEWTON = 50
MAX_BISECTION = 200
LOW = -0.99
HIGH = 10.0
RATE_SCALE = Decimal("0.000001")


def _parse_date(value: date | str) -> date:
    return value if isinstance(value, date) else date.fromisoformat(value)


def xirr(flows: Sequence[tuple[date | str, Decimal | float | int]]) -> Decimal | None:
    """Yearly rate r where sum(amount / (1 + r)^(days / 365)) = 0, or None."""
    live: list[tuple[date, float]] = []
    for d, a in flows:
        v = float(a)
        if not math.isclose(v, 0.0, abs_tol=1e-12):
            live.append((_parse_date(d), v))
    if len(live) < 2:
        return None
    if not any(a > 0 for _, a in live) or not any(a < 0 for _, a in live):
        return None

    first = min(d for d, _ in live)
    if all(d == first for d, _ in live):
        return None
    terms = [((d - first).days / 365.0, a) for d, a in live]

    def npv(r: float) -> float:
        base = 1.0 + r
        return sum(amount / (base**t) for t, amount in terms)

    def slope(r: float) -> float:
        base = 1.0 + r
        return sum(-(t * amount) / (base ** (t + 1.0)) for t, amount in terms)

    rate = _newton(npv, slope)
    if rate is None:
        rate = _bisect(npv)
    if rate is None or not math.isfinite(rate):
        return None
    return Decimal(str(rate)).quantize(RATE_SCALE, rounding=ROUND_HALF_UP)


def _newton(f: Callable[[float], float], df: Callable[[float], float]) -> float | None:
    r = 0.1
    for _ in range(MAX_NEWTON):
        try:
            d = df(r)
            if not math.isfinite(d) or math.isclose(d, 0.0, abs_tol=1e-15):
                return None
            next_r = r - f(r) / d
        except (OverflowError, ZeroDivisionError, ValueError):
            return None
        if not math.isfinite(next_r) or next_r <= -1.0:
            return None
        if abs(next_r - r) < TOLERANCE:
            return next_r if LOW <= next_r <= HIGH else None
        r = next_r
    return None


def _bisect(f: Callable[[float], float]) -> float | None:
    lo = LOW
    hi = HIGH
    try:
        f_lo = f(lo)
        f_hi = f(hi)
    except (OverflowError, ZeroDivisionError, ValueError):
        return None
    if math.isclose(f_lo, 0.0, abs_tol=1e-12):
        return lo
    if (f_lo > 0) == (f_hi > 0):
        return None
    for _ in range(MAX_BISECTION):
        mid = (lo + hi) / 2.0
        try:
            f_mid = f(mid)
        except (OverflowError, ZeroDivisionError, ValueError):
            return None
        if math.isclose(f_mid, 0.0, abs_tol=1e-12) or hi - lo < TOLERANCE:
            return mid
        if (f_mid > 0) == (f_lo > 0):
            lo = mid
            f_lo = f_mid
        else:
            hi = mid
    return (lo + hi) / 2.0
