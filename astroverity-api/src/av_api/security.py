"""Pure-ASGI guard: auth, per-IP rate limits, admission control and request-body limits.

It runs before the multipart body is parsed, so a refused upload never costs disk or memory.
"""

from __future__ import annotations

import hmac
import json
import threading
import time
from collections import defaultdict, deque
from collections.abc import Awaitable, Callable
from typing import Any

from .config import Settings
from .metrics import Metrics

type Scope = dict[str, Any]
type Receive = Callable[[], Awaitable[dict[str, Any]]]
type Send = Callable[[dict[str, Any]], Awaitable[None]]
API = "/api/v1"


class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._last_gc = time.monotonic()

    def hit(self, bucket: str, ip: str, limit: int, window: float = 60.0) -> float | None:
        """Record a request. Returns None if allowed, else seconds until the client may retry."""
        now = time.monotonic()
        with self._lock:
            dq = self._hits[(bucket, ip)]
            while dq and now - dq[0] > window:
                dq.popleft()
            if len(dq) >= limit:
                return max(1.0, window - (now - dq[0]))
            dq.append(now)
            if now - self._last_gc > 300:
                self._last_gc = now
                for k in [k for k, v in self._hits.items() if not v or now - v[-1] > window]:
                    del self._hits[k]
            return None


class TooLarge(Exception):
    pass


async def _send_json(send: Send, status: int, detail: str, headers: dict[str, str] | None = None) -> None:
    body = json.dumps({"detail": detail}).encode()
    hdrs = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
    hdrs += [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()]
    await send({"type": "http.response.start", "status": status, "headers": hdrs})
    await send({"type": "http.response.body", "body": body})


class Guard:
    def __init__(
        self, app: Any, settings: Settings, manager: Any, metrics: Metrics, limiter: RateLimiter | None = None, engine: Any = None
    ):
        self.app, self.s, self.mgr, self.m, self.engine = app, settings, manager, metrics, engine
        self.limiter = limiter or RateLimiter()

    def client_ip(self, scope: Scope) -> str:
        if self.s.trust_proxy:
            for k, v in scope.get("headers", []):
                if k == b"x-forwarded-for":
                    hops = [h.strip() for h in v.decode("latin-1").split(",") if h.strip()]
                    if hops:
                        return hops[-1]  # the hop appended by our own proxy
        client = scope.get("client")
        return client[0] if client else "unknown"

    def _authorised(self, scope: Scope) -> bool:
        key = self.s.api_key
        if not key:
            return True
        supplied = ""
        for k, v in scope.get("headers", []):
            if k == b"authorization" and v[:7].lower() == b"bearer ":
                supplied = v[7:].decode("latin-1").strip()
            elif k == b"x-api-key":
                supplied = v.decode("latin-1").strip()
        return hmac.compare_digest(supplied.encode(), key.encode())

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        method, path = scope["method"], scope["path"]
        public = method == "OPTIONS" or path == f"{API}/health" or path.startswith(f"{API}/files/")
        retry = {"Retry-After": str(self.s.retry_after_seconds)}

        if not public and not self._authorised(scope):
            self.m.rejected.labels("unauthorised").inc()
            return await _send_json(send, 401, "A valid API key is required.", {"WWW-Authenticate": "Bearer"})
        if method != "OPTIONS":
            ip = self.client_ip(scope)
            is_create = method == "POST" and path == f"{API}/jobs"
            wait = (
                self.limiter.hit("jobs", ip, self.s.rate_jobs_per_min)
                if is_create
                else self.limiter.hit("all", ip, self.s.rate_requests_per_min)
            )
            if wait is not None:
                self.m.rejected.labels("rate_limited").inc()
                return await _send_json(send, 429, "Too many requests. Please slow down.", {"Retry-After": str(int(wait) + 1)})
            if is_create:
                if self.mgr.stopping.is_set():
                    self.m.rejected.labels("shutting_down").inc()
                    return await _send_json(send, 503, "The service is shutting down. Please retry shortly.", retry)
                if not self.engine.ready:
                    self.m.rejected.labels("model_not_ready").inc()
                    return await _send_json(send, 503, "The model is still loading. Please retry shortly.", retry)
                if not self.mgr.has_capacity():
                    self.m.rejected.labels("queue_full").inc()
                    return await _send_json(send, 503, "The processing queue is full. Please retry shortly.", retry)

        limit = self.s.max_upload_mb * 1024 * 1024
        if method in {"POST", "PUT", "PATCH"}:
            for k, v in scope.get("headers", []):
                if k == b"content-length" and v.isdigit() and int(v) > limit:
                    self.m.rejected.labels("too_large").inc()
                    return await _send_json(send, 413, f"Upload larger than {self.s.max_upload_mb} MB.")
        seen, started = 0, False

        async def counted() -> dict:
            nonlocal seen
            msg = await receive()
            if msg["type"] == "http.request":
                seen += len(msg.get("body", b""))
                if seen > limit:
                    raise TooLarge()
            return msg

        async def tracked(msg: dict) -> None:
            nonlocal started
            started = started or msg["type"] == "http.response.start"
            await send(msg)

        try:
            await self.app(scope, counted, tracked)
        except TooLarge:
            self.m.rejected.labels("too_large").inc()
            if not started:
                await _send_json(send, 413, f"Upload larger than {self.s.max_upload_mb} MB.")


class SecurityHeaders:
    def __init__(self, app: Any):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def wrapped(msg: dict) -> None:
            if msg["type"] == "http.response.start":
                headers = list(msg.get("headers", []))
                present = {k for k, _ in headers}
                if b"x-content-type-options" not in present:
                    headers.append((b"x-content-type-options", b"nosniff"))
                if b"referrer-policy" not in present:
                    headers.append((b"referrer-policy", b"no-referrer"))
                msg = {**msg, "headers": headers}
            await send(msg)

        await self.app(scope, receive, wrapped)
