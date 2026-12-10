"""Job engine: bounded queue, worker pool, memory budget, cancellation, TTL cleanup, graceful shutdown."""

from __future__ import annotations

import json
import logging
import os
import queue
import shutil
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .config import Settings
from .db import JobStore
from .engines.base import Engine, RunRequest
from .errors import ApiError, JobCancelled, JobInterrupted, scrub
from .metrics import Metrics, peak_rss_bytes

log = logging.getLogger("av.jobs")

STAGES = ["upload", "calibrate", "align", "noise", "denoise", "trails", "background", "verify"]
WEIGHTS = {
    "upload": 0.02,
    "calibrate": 0.12,
    "align": 0.12,
    "noise": 0.08,
    "denoise": 0.5,
    "trails": 0.05,
    "background": 0.05,
    "verify": 0.06,
}
URL_KEYS = {
    "before": "before_url",
    "after": "after_url",
    "provenance": "provenance_url",
    "uncertainty": "uncertainty_url",
    "background": "background_url",
    "fits": "fits_url",
}
GiB = 1024**3


def estimate_job_bytes(mode: str, frames: int, width: int, height: int) -> int:
    """Rough peak-RAM model: ~16 bytes/pixel/frame for the stack buffers + ~48 bytes/pixel of full-frame working
    arrays + 0.5 GiB overhead. 40 frames at 3008x3008 -> ~6.3 GiB, in line with the observed ~6 GB."""
    px = width * height
    per_frame = 16 * frames if mode == "stack" else 0
    return int(px * (per_frame + 48) + 0.5 * GiB)


def max_frames_for(width: int, height: int, limit_bytes: int) -> int:
    px = width * height
    return max(0, int((limit_bytes - 0.5 * GiB - 48 * px) // (16 * px)))


class StageTracker:
    def __init__(self, skipped: set[str]):
        self.status = {s: ("skipped" if s in skipped else "pending") for s in STAGES}
        self.frac = {s: 0.0 for s in STAGES}
        self.status["upload"], self.frac["upload"] = "done", 1.0
        self.current = "upload"
        self._t0: dict[str, float] = {}
        self.seconds: dict[str, float] = {}

    def update(self, stage: str, f: float) -> bool:
        if stage not in self.status or self.status[stage] == "skipped":
            return False
        now = time.monotonic()
        self._t0.setdefault(stage, now)
        new = "done" if f >= 1.0 else "running"
        changed = stage != self.current or new != self.status[stage]
        self.status[stage], self.frac[stage], self.current = new, max(self.frac[stage], f), stage
        if new == "done":
            self.seconds[stage] = round(now - self._t0[stage], 3)
        return changed

    def finish(self) -> None:
        for s in STAGES:
            if self.status[s] != "skipped":
                self.status[s], self.frac[s] = "done", 1.0

    def stages(self) -> list[dict[str, str]]:
        return [{"id": s, "status": self.status[s]} for s in STAGES]

    def progress(self) -> float:
        act = [s for s in STAGES if self.status[s] != "skipped"]
        tot = sum(WEIGHTS[s] for s in act)
        return round(min(0.99, sum(WEIGHTS[s] * self.frac[s] for s in act) / tot), 4)


def initial_stages(skipped: set[str]) -> list[dict[str, str]]:
    return StageTracker(skipped).stages()


def skipped_stages(mode: str, remove_trails: bool, flatten_background: bool) -> set[str]:
    sk: set[str] = set()
    if mode != "stack":
        sk.add("align")
        if not remove_trails:
            sk.add("trails")
    if not flatten_background:
        sk.add("background")
    return sk


@dataclass
class JobSpec:
    job_id: str
    mode: str
    files: list[Path]
    display_names: list[str]
    remove_trails: bool
    flatten_background: bool
    blind_noise: bool
    est_bytes: int
    input_bytes: int
    client: str = ""
    cancel: threading.Event = field(default_factory=threading.Event)


class MemoryBudget:
    def __init__(self, total_bytes: int):
        self.total, self.used = total_bytes, 0
        self._cv = threading.Condition()

    def acquire(self, n: int, should_stop) -> bool:
        with self._cv:
            while self.used + n > self.total and self.used > 0:
                if should_stop():
                    return False
                self._cv.wait(0.2)
            self.used += n
            return True

    def release(self, n: int) -> None:
        with self._cv:
            self.used = max(0, self.used - n)
            self._cv.notify_all()


def available_ram_bytes() -> int:
    try:
        import psutil

        return int(psutil.virtual_memory().available)
    except Exception:
        try:
            with open("/proc/meminfo") as fh:
                for line in fh:
                    if line.startswith("MemAvailable:"):
                        return int(line.split()[1]) * 1024
        except OSError:
            pass
        return 4 * GiB


class JobManager:
    def __init__(self, s: Settings, store: JobStore, engine: Engine, metrics: Metrics):
        self.s, self.store, self.engine, self.m = s, store, engine, metrics
        self.q: queue.Queue[str] = queue.Queue(maxsize=s.queue_max)
        self.specs: dict[str, JobSpec] = {}
        self.running: set[str] = set()
        self.uploading: set[str] = set()
        self._lock = threading.Lock()
        self.stopping = threading.Event()
        self.abort = threading.Event()
        self.threads: list[threading.Thread] = []
        budget = (s.memory_budget_gb * GiB) if s.memory_budget_gb else 0.8 * available_ram_bytes()
        self.budget = MemoryBudget(int(budget))
        self.m.set_refresh(self._refresh_gauges)

    # ------------------------------------------------------------------ lifecycle
    def job_dir(self, job_id: str) -> Path:
        return self.s.jobs_dir / job_id

    def default_workers(self) -> int:
        if self.s.workers:
            return self.s.workers
        if str(self.engine.device).startswith("cuda"):
            return 1
        return max(1, min(os.cpu_count() or 1, int(self.budget.total // (3 * GiB)), 4))

    def start_workers(self) -> None:
        n = self.default_workers()
        for i in range(n):
            t = threading.Thread(target=self._loop, name=f"av-worker-{i}", daemon=True)
            t.start()
            self.threads.append(t)
        log.info(
            "workers started",
            extra={"ctx": {"workers": n, "device": self.engine.device, "memory_budget_gb": round(self.budget.total / GiB, 2)}},
        )

    def stop(self) -> None:
        """Stop accepting work, let running jobs finish within the grace period, fail the rest cleanly."""
        self.stopping.set()
        self._fail_queued("interrupted: the service is shutting down")
        deadline = time.monotonic() + self.s.shutdown_grace_seconds
        while self.running and time.monotonic() < deadline:
            time.sleep(0.05)
        self.abort.set()
        for t in self.threads:
            t.join(timeout=5)
        for jid in list(self.running):
            self.store.update(jid, status="failed", error="interrupted: the service is shutting down")

    def _fail_queued(self, message: str) -> None:
        while True:
            try:
                jid = self.q.get_nowait()
            except queue.Empty:
                return
            self.store.update(jid, status="failed", error=message)
            self.specs.pop(jid, None)

    # ------------------------------------------------------------------ admission
    def has_capacity(self) -> bool:
        return not self.q.full()

    def enqueue(self, spec: JobSpec) -> None:
        if self.stopping.is_set():
            raise ApiError(
                503, "The service is shutting down. Please retry shortly.", {"Retry-After": str(self.s.retry_after_seconds)}
            )
        with self._lock:
            self.specs[spec.job_id] = spec
            try:
                self.q.put_nowait(spec.job_id)
            except queue.Full:
                self.specs.pop(spec.job_id, None)
                raise ApiError(
                    503, "The processing queue is full. Please retry shortly.", {"Retry-After": str(self.s.retry_after_seconds)}
                ) from None

    # ------------------------------------------------------------------ cancel / delete
    def delete(self, job_id: str) -> bool:
        row = self.store.get(job_id)
        if row is None:
            return False
        spec = self.specs.get(job_id)
        if spec is not None:
            spec.cancel.set()
        self.store.delete(job_id)
        if job_id not in self.running:  # a running worker removes the folder itself once it has stopped
            shutil.rmtree(self.job_dir(job_id), ignore_errors=True)
        return True

    # ------------------------------------------------------------------ worker
    def _loop(self) -> None:
        while not self.abort.is_set():
            try:
                jid = self.q.get(timeout=0.2)
            except queue.Empty:
                if self.stopping.is_set():
                    return
                continue
            spec = self.specs.get(jid)
            if spec is None or spec.cancel.is_set():
                self.specs.pop(jid, None)
                shutil.rmtree(self.job_dir(jid), ignore_errors=True)
                continue
            self._run(spec)

    def _run(self, spec: JobSpec) -> None:
        jid = spec.job_id
        tracker = StageTracker(skipped_stages(spec.mode, spec.remove_trails, spec.flatten_background))
        stop = lambda: spec.cancel.is_set() or self.abort.is_set()  # noqa: E731
        if not self.budget.acquire(spec.est_bytes, stop):
            self._finish_stopped(spec)
            return
        self.running.add(jid)
        t0 = time.monotonic()
        last = [0.0]
        status, reason = "done", ""

        def progress(stage: str, f: float) -> None:
            if spec.cancel.is_set():
                raise JobCancelled()
            if self.abort.is_set():
                raise JobInterrupted()
            changed = tracker.update(stage, f)
            now = time.monotonic()
            if changed or now - last[0] > 0.2:
                last[0] = now
                self.store.update(
                    jid, status="running", stage=tracker.current, progress=tracker.progress(), stages=tracker.stages()
                )

        try:
            self.store.update(jid, status="running", stage="calibrate", progress=0.0, stages=tracker.stages())
            out_dir = self.job_dir(jid) / "out"
            req = RunRequest(
                files=spec.files,
                display_names=spec.display_names,
                mode=spec.mode,
                remove_trails=spec.remove_trails,
                flatten_background=spec.flatten_background,
                blind_noise=spec.blind_noise,
                out_dir=out_dir,
            )
            res = self.engine.run(req, progress)
            if spec.cancel.is_set():
                raise JobCancelled()
            res.report["seconds"] = round(time.monotonic() - t0, 2)
            (out_dir / "report.json").write_text(json.dumps(res.report))
            base = f"/api/v1/files/{jid}"
            result: dict[str, Any] = {"width": res.width, "height": res.height, "engine": res.engine}
            for kind, key in URL_KEYS.items():
                result[key] = f"{base}/{res.files[kind]}" if kind in res.files else None
            result["report"] = res.report
            tracker.finish()
            self.store.update(
                jid,
                status="done",
                stage="verify",
                progress=1.0,
                stages=tracker.stages(),
                result=result,
                error=None,
                expires=time.time() + self.s.job_ttl_seconds,
            )
        except JobCancelled:
            status = "cancelled"
        except JobInterrupted:
            status, reason = "failed", "interrupted"
            self.store.update(jid, status="failed", error="interrupted: the service is shutting down")
        except ApiError as e:
            status, reason = "failed", "invalid_input"
            self.store.update(jid, status="failed", error=e.detail, stages=tracker.stages())
        except Exception:
            status, reason = "failed", "engine_error"
            log.exception("job failed", extra={"ctx": {"job_id": jid}})
            self.store.update(
                jid,
                status="failed",
                stages=tracker.stages(),
                expires=time.time() + self.s.job_ttl_seconds,
                error=scrub(f"Processing failed unexpectedly (reference {jid[:8]}). Please try again or use different frames."),
            )
        finally:
            self.running.discard(jid)
            self.budget.release(spec.est_bytes)
            shutil.rmtree(self.job_dir(jid) / "in", ignore_errors=True)  # inputs are not retained
            if spec.cancel.is_set():
                shutil.rmtree(self.job_dir(jid), ignore_errors=True)
            self.specs.pop(jid, None)
            self._record(spec, tracker, status, reason, time.monotonic() - t0)

    def _finish_stopped(self, spec: JobSpec) -> None:
        if not spec.cancel.is_set():
            self.store.update(spec.job_id, status="failed", error="interrupted: the service is shutting down")
        shutil.rmtree(self.job_dir(spec.job_id) / "in", ignore_errors=True)
        self.specs.pop(spec.job_id, None)

    def _record(self, spec: JobSpec, tracker: StageTracker, status: str, reason: str, seconds: float) -> None:
        self.m.jobs.labels(status, spec.mode).inc()
        self.m.duration.labels(spec.mode).observe(seconds)
        for st, sec in tracker.seconds.items():
            self.m.stage.labels(st).observe(sec)
        if status == "failed":
            self.m.failures.labels(reason).inc()
        log.info(
            "job finished",
            extra={
                "ctx": {
                    "job_id": spec.job_id,
                    "status": status,
                    "mode": spec.mode,
                    "frames": len(spec.files),
                    "input_bytes": spec.input_bytes,
                    "device": self.engine.device,
                    "seconds": round(seconds, 2),
                    "stage_seconds": tracker.seconds,
                    "peak_rss_mb": round(peak_rss_bytes() / 1e6, 1),
                    "gpu_mem_mb": round((self.engine.gpu_memory_bytes() or 0) / 1e6, 1),
                    "est_job_gb": round(spec.est_bytes / GiB, 2),
                }
            },
        )

    # ------------------------------------------------------------------ housekeeping
    def sweep(self) -> int:
        """Delete expired jobs and orphaned folders. Returns the number of folders removed."""
        removed, now = 0, time.time()
        for jid in self.store.expired(now):
            if jid in self.running:
                continue
            shutil.rmtree(self.job_dir(jid), ignore_errors=True)
            self.store.delete(jid)
            removed += 1
        known = self.store.ids()
        if self.s.jobs_dir.exists():
            for d in self.s.jobs_dir.iterdir():
                if d.name in known or d.name in self.uploading or d.name in self.running:
                    continue
                if d.is_dir() and now - d.stat().st_mtime > 600:
                    shutil.rmtree(d, ignore_errors=True)
                    removed += 1
        return removed

    def _refresh_gauges(self) -> None:
        self.m.queue_depth.set(self.q.qsize())
        self.m.running.set(len(self.running))
        self.m.model_loaded.set(1 if self.engine.ready else 0)
        gm = self.engine.gpu_memory_bytes()
        if gm is not None:
            self.m.gpu_mem.set(gm)
