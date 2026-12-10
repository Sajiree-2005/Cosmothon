from __future__ import annotations

from ..config import Settings
from .base import Engine


def make_engine(settings: Settings) -> Engine:
    if settings.engine == "fake":
        from .fake import FakeEngine

        return FakeEngine(settings)  # type: ignore[return-value]
    from .real import AstroVerityEngine

    return AstroVerityEngine(settings)  # type: ignore[return-value]
