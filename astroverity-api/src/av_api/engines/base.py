"""Engine interface: anything that can turn FITS frames into cleaned images + a report."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

Progress = Callable[[str, float], None]  # (stage, fraction within stage)


@dataclass
class RunRequest:
    files: list[Path]
    display_names: list[str]
    mode: str  # "single" | "stack"
    remove_trails: bool
    flatten_background: bool
    blind_noise: bool
    out_dir: Path


@dataclass
class RunResult:
    width: int
    height: int
    engine: str
    report: dict
    files: dict[str, str]  # kind -> stable file name inside out_dir
    notes: list[str] = field(default_factory=list)


class Engine(Protocol):
    name: str
    device: str
    ready: bool
    load_error: str | None
    expected_shape: tuple[int, int] | None
    pattern: str | None
    calibration_flags: dict
    onnx_active: bool

    def load(self) -> None: ...
    def run(self, req: RunRequest, progress: Progress) -> RunResult: ...
    def gpu_memory_bytes(self) -> int | None: ...
