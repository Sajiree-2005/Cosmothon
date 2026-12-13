"""Configuration: environment variables only. Defaults are documented in the README."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from . import __version__


def _bool(v: str | None, default: bool) -> bool:
    return default if v is None else v.strip().lower() in {"1", "true", "yes", "on"}


def _num(name: str, default: float) -> float:
    raw = os.environ.get(name)
    if raw is None or raw == "":
        return default
    try:
        return float(raw)
    except ValueError as exc:
        raise ValueError(f"{name} must be a number, got {raw!r}") from exc


@dataclass(frozen=True)
class Settings:
    env: str = "production"  # AV_ENV: production | development
    version: str = __version__
    project_dir: Path | None = None  # ASTROVERITY_PROJECT
    data_dir: Path = Path("./data")  # AV_DATA_DIR
    engine: str = "astroverity"  # AV_ENGINE: astroverity | fake (tests/dev only)
    device: str = "auto"  # ASTROVERITY_DEVICE: auto | cpu | cuda
    use_onnx: bool = False  # AV_USE_ONNX (CPU single-frame path, parity-checked at startup)
    onnx_tolerance: float = 1e-3  # AV_ONNX_TOLERANCE (max abs diff in the stabilised domain)
    max_files: int = 60  # AV_MAX_FILES
    max_upload_mb: int = 2048  # AV_MAX_UPLOAD_MB (whole request; keep nginx client_max_body_size above it)
    max_file_mb: int = 200  # AV_MAX_FILE_MB (single file)
    max_megapixels: float = 16.0  # AV_MAX_MEGAPIXELS (per frame)
    max_job_memory_gb: float = 8.0  # AV_MAX_JOB_MEMORY_GB (estimated peak RAM of one job)
    memory_budget_gb: float | None = None  # AV_MEMORY_BUDGET_GB (all running jobs; default 80% of RAM)
    workers: int | None = None  # AV_WORKERS (default: 1 on GPU, RAM-sized on CPU)
    queue_max: int = 8  # AV_QUEUE_MAX (waiting jobs)
    job_ttl_seconds: int = 86400  # AV_JOB_TTL_SECONDS
    cleanup_interval_seconds: float = 60.0  # AV_CLEANUP_INTERVAL_SECONDS
    retry_after_seconds: int = 30  # AV_RETRY_AFTER_SECONDS
    shutdown_grace_seconds: float = 30.0  # AV_SHUTDOWN_GRACE_SECONDS
    cors_origins: tuple[str, ...] = field(default_factory=tuple)  # AV_CORS_ORIGINS (comma separated)
    api_key: str | None = None  # AV_API_KEY (enables bearer / X-API-Key auth)
    rate_jobs_per_min: int = 10  # AV_RATE_LIMIT_JOBS_PER_MIN (per IP, POST /jobs)
    rate_requests_per_min: int = 1200  # AV_RATE_LIMIT_REQUESTS_PER_MIN (per IP, everything else)
    trust_proxy: bool = False  # AV_TRUST_PROXY (use right-most X-Forwarded-For hop)
    log_level: str = "INFO"  # AV_LOG_LEVEL
    fake_delay_seconds: float = 0.0  # AV_FAKE_DELAY_SECONDS (fake engine only)

    @property
    def is_dev(self) -> bool:
        return self.env == "development"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "jobs.sqlite3"

    @property
    def jobs_dir(self) -> Path:
        return self.data_dir / "jobs"

    @classmethod
    def from_env(cls) -> Settings:
        e = os.environ
        proj = e.get("ASTROVERITY_PROJECT")
        origins = tuple(o.strip() for o in e.get("AV_CORS_ORIGINS", e.get("AV_CORS", "")).split(",") if o.strip())
        budget = e.get("AV_MEMORY_BUDGET_GB")
        workers = e.get("AV_WORKERS")
        s = cls(
            env=e.get("AV_ENV", "production").lower(),
            project_dir=Path(proj) if proj else None,
            data_dir=Path(e.get("AV_DATA_DIR", "./data")),
            engine=e.get("AV_ENGINE", "astroverity").lower(),
            device=e.get("ASTROVERITY_DEVICE", "auto").lower(),
            use_onnx=_bool(e.get("AV_USE_ONNX"), False),
            onnx_tolerance=_num("AV_ONNX_TOLERANCE", 1e-3),
            max_files=int(_num("AV_MAX_FILES", 60)),
            max_upload_mb=int(_num("AV_MAX_UPLOAD_MB", 2048)),
            max_file_mb=int(_num("AV_MAX_FILE_MB", 200)),
            max_megapixels=_num("AV_MAX_MEGAPIXELS", 16.0),
            max_job_memory_gb=_num("AV_MAX_JOB_MEMORY_GB", 8.0),
            memory_budget_gb=float(budget) if budget else None,
            workers=int(workers) if workers else None,
            queue_max=int(_num("AV_QUEUE_MAX", 8)),
            job_ttl_seconds=int(_num("AV_JOB_TTL_SECONDS", 86400)),
            cleanup_interval_seconds=_num("AV_CLEANUP_INTERVAL_SECONDS", 60.0),
            retry_after_seconds=int(_num("AV_RETRY_AFTER_SECONDS", 30)),
            shutdown_grace_seconds=_num("AV_SHUTDOWN_GRACE_SECONDS", 30.0),
            cors_origins=origins,
            api_key=e.get("AV_API_KEY") or None,
            rate_jobs_per_min=int(_num("AV_RATE_LIMIT_JOBS_PER_MIN", 10)),
            rate_requests_per_min=int(_num("AV_RATE_LIMIT_REQUESTS_PER_MIN", 1200)),
            trust_proxy=_bool(e.get("AV_TRUST_PROXY"), False),
            log_level=e.get("AV_LOG_LEVEL", "INFO").upper(),
            fake_delay_seconds=_num("AV_FAKE_DELAY_SECONDS", 0.0),
        )
        s.validate()
        return s

    def validate(self) -> None:
        if self.env not in {"production", "development"}:
            raise ValueError("AV_ENV must be 'production' or 'development'")
        if self.engine not in {"astroverity", "fake"}:
            raise ValueError("AV_ENGINE must be 'astroverity' or 'fake'")
        if "*" in self.cors_origins and not self.is_dev:
            raise ValueError("AV_CORS_ORIGINS=* is only allowed when AV_ENV=development")
        if self.engine == "fake" and not self.is_dev:
            raise ValueError("AV_ENGINE=fake is only allowed when AV_ENV=development")
        if self.engine == "astroverity" and self.project_dir is None:
            raise ValueError("ASTROVERITY_PROJECT must point at the AstroVerity project folder")
        if self.max_files < 1 or self.queue_max < 1 or self.job_ttl_seconds < 1:
            raise ValueError("AV_MAX_FILES, AV_QUEUE_MAX and AV_JOB_TTL_SECONDS must be positive")
