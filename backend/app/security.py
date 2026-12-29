"""Security middleware, bounded sliding-window rate limiting, and client IP extraction."""

from __future__ import annotations

import ipaddress
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

MAX_BODY_BYTES = 256 * 1024  # 256 KB
MAX_TRACKED_KEYS = 2000


def extract_client_ip(request: Request) -> str:
    """Extract a validated client IP from trusted proxy headers or socket peer."""
    for header_name in ("x-vercel-forwarded-for", "x-forwarded-for", "x-real-ip"):
        raw = request.headers.get(header_name)
        if not raw:
            continue
        first = raw.split(",")[0].strip()
        try:
            ipaddress.ip_address(first)
            return first
        except ValueError:
            continue
    return request.client.host if request.client and request.client.host else "local"


class _BoundedSlidingWindowLimiter:
    def __init__(self) -> None:
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _evict_if_oversized(self, now: float, window_sec: int) -> None:
        if len(self._buckets) < MAX_TRACKED_KEYS:
            return
        cutoff = now - max(window_sec, 60)
        stale = [k for k, q in self._buckets.items() if not q or q[-1] <= cutoff]
        for k in stale:
            self._buckets.pop(k, None)
        while len(self._buckets) >= MAX_TRACKED_KEYS:
            oldest = next(iter(self._buckets))
            self._buckets.pop(oldest, None)

    def check(self, key: str, limit: int, window_sec: int) -> tuple[bool, int]:
        with self._lock:
            now = time.monotonic()
            self._evict_if_oversized(now, window_sec)
            dq = self._buckets[key]
            cutoff = now - window_sec
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if len(dq) < limit:
                dq.append(now)
                return True, 0
            retry_after = max(1, int(dq[0] + window_sec - now + 0.999))
            return False, retry_after


rate_limiter = _BoundedSlidingWindowLimiter()


def enforce_rate_limit(request: Request, bucket: str, limit: int, window_sec: int) -> None:
    ip = extract_client_ip(request)
    allowed, retry_after = rate_limiter.check(f"{bucket}:{ip}", limit=limit, window_sec=window_sec)
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded. Retry after the cooldown window resets.",
            headers={"Retry-After": str(retry_after)},
        )


class SecurityHeadersAndBodyLimitMiddleware(BaseHTTPMiddleware):
    """Attach defensive HTTP headers and cap request body size against DoS."""

    async def dispatch(self, request: Request, call_next):
        content_length = request.headers.get("content-length")
        if content_length is not None:
            try:
                if int(content_length) > MAX_BODY_BYTES:
                    return JSONResponse(status_code=413, content={"detail": "Request payload too large."})
            except ValueError:
                return JSONResponse(status_code=400, content={"detail": "Invalid Content-Length header."})

        if request.method in {"POST", "PUT", "PATCH"}:
            body = await request.body()
            if len(body) > MAX_BODY_BYTES:
                return JSONResponse(status_code=413, content={"detail": "Request payload too large."})

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=(), browsing-topics=()"
        )
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response
