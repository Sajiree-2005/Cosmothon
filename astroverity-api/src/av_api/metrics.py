
"""Prometheus metrics (served at /metrics/prom)."""

from __future__ import annotations

import sys
from collections.abc import Callable

import psutil
from prometheus_client import (
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    generate_latest,
)

try:
    import resource
except ImportError:
    resource = None

_JOB_BUCKETS = (1, 2, 5, 10, 20, 40, 80, 160, 320, 640, 1280)

def peak_rss_bytes() -> int:
    """Return peak resident memory in bytes, across Windows and Unix."""

    if resource is not None:
        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss

        # Linux reports KiB; macOS reports bytes.
        if sys.platform == "darwin":
            return int(peak)

        return int(peak) * 1024

    # Windows: psutil exposes Peak Working Set in bytes.
    info = psutil.Process().memory_info()
    return int(getattr(info, "peak_wset", info.rss))

class Metrics:
    def __init__(self) -> None:
        self.registry = CollectorRegistry()
        r = self.registry

        self.queue_depth = Gauge(
            "astroverity_queue_depth",
            "Jobs waiting for a worker",
            registry=r,
        )
        self.running = Gauge(
            "astroverity_jobs_running",
            "Jobs currently running",
            registry=r,
        )
        self.jobs = Counter(
            "astroverity_jobs_total",
            "Finished jobs",
            ["status", "mode"],
            registry=r,
        )
        self.failures = Counter(
            "astroverity_job_failures_total",
            "Failed jobs by reason",
            ["reason"],
            registry=r,
        )
        self.duration = Histogram(
            "astroverity_job_duration_seconds",
            "Job wall time",
            ["mode"],
            buckets=_JOB_BUCKETS,
            registry=r,
        )
        self.stage = Histogram(
            "astroverity_stage_duration_seconds",
            "Time spent per stage",
            ["stage"],
            buckets=_JOB_BUCKETS,
            registry=r,
        )
        self.rejected = Counter(
            "astroverity_requests_rejected_total",
            "Requests refused before processing",
            ["reason"],
            registry=r,
        )
        self.peak_rss = Gauge(
            "astroverity_process_peak_rss_bytes",
            "Peak resident memory of the process",
            registry=r,
        )
        self.gpu_mem = Gauge(
            "astroverity_gpu_memory_allocated_bytes",
            "CUDA memory allocated by PyTorch",
            registry=r,
        )
        self.model_loaded = Gauge(
            "astroverity_model_loaded",
            "1 when the model is warm",
            registry=r,
        )

        self._refresh: Callable[[], None] = lambda: None

    def set_refresh(self, fn: Callable[[], None]) -> None:
        self._refresh = fn

    def render(self) -> bytes:
        self._refresh()
        self.peak_rss.set(peak_rss_bytes())
        return generate_latest(self.registry)