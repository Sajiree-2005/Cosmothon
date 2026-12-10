"""HTTP-facing errors and message hygiene (no paths, no stack traces)."""

from __future__ import annotations

import re


class ApiError(Exception):
    """An error whose message is safe to show to users."""

    def __init__(self, status: int, detail: str, headers: dict[str, str] | None = None):
        super().__init__(detail)
        self.status = status
        self.detail = detail
        self.headers = headers or {}


class JobCancelled(Exception):
    """Raised inside a worker (via the progress callback) when the job was cancelled."""


class JobInterrupted(Exception):
    """Raised inside a worker when the service is shutting down."""


class EngineNotReady(Exception):
    pass


_PATH = re.compile(r"(?:[A-Za-z]:\\|/)[^\s:'\"<>|]*[/\\][^\s:'\"<>|]+")


def scrub(message: str, limit: int = 300) -> str:
    """Remove filesystem paths and cap the length of a message before it leaves the process."""
    msg = _PATH.sub("<path>", message)
    msg = " ".join(msg.split())
    return msg[:limit]
