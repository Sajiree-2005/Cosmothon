"""FastAPI application: the /api/v1 contract expected by the web frontend."""

from __future__ import annotations

import asyncio
import json
import logging
import math
import re
import shutil
import threading
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from anyio import to_thread
from fastapi import APIRouter, FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, ValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import validation
from .config import Settings
from .db import JobStore
from .engines import make_engine
from .engines.base import Engine
from .errors import ApiError, scrub
from .jobs import GiB, JobManager, JobSpec, estimate_job_bytes, initial_stages, max_frames_for, skipped_stages
from .logging_setup import setup_logging
from .metrics import Metrics
from .security import Guard, RateLimiter, SecurityHeaders

log = logging.getLogger("av.api")
JOB_ID = re.compile(r"^[0-9a-f]{32}$")
SERVED = {
    "before.png": "image/png",
    "after.png": "image/png",
    "provenance.png": "image/png",
    "uncertainty.png": "image/png",
    "background.png": "image/png",
    "cleaned.fits": "application/fits",
    "report.json": "application/json",
}
REPORT_FILES = {
    "summary": "summary.json",
    "metrics": "metrics.json",
    "equivalent_frames": "equivalent_frames.json",
    "calibration_report": "calibration_report.json",
}


class JobOptions(BaseModel):
    remove_trails: bool = True
    flatten_background: bool = True
    blind_noise: bool = False


def _clean_json(o: Any) -> Any:
    """NaN/Infinity are not valid JSON: report them as null rather than failing or inventing a value."""
    if isinstance(o, float):
        return o if math.isfinite(o) else None
    if isinstance(o, dict):
        return {k: _clean_json(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_clean_json(v) for v in o]
    return o


class Context:
    def __init__(self, settings: Settings, engine: Engine | None):
        self.s = settings
        self.metrics = Metrics()
        self.engine = engine or make_engine(settings)
        settings.jobs_dir.mkdir(parents=True, exist_ok=True)
        self.store = JobStore(settings.db_path)
        self.mgr = JobManager(settings, self.store, self.engine, self.metrics)
        self.limiter = RateLimiter()


def _job_view(row: dict) -> dict:
    out = {
        "job_id": row["job_id"],
        "status": row["status"],
        "stage": row["stage"],
        "progress": row["progress"],
        "error": row["error"],
        "stages": row["stages"],
    }
    if row["status"] == "done" and row["result"]:
        out["result"] = row["result"]
    return out


def create_app(settings: Settings | None = None, engine: Engine | None = None) -> FastAPI:
    s = settings or Settings.from_env()
    setup_logging(s.log_level)
    ctx = Context(s, engine)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        n = ctx.store.mark_interrupted("interrupted: the service restarted while this job was in progress")
        if n:
            log.warning("marked interrupted jobs", extra={"ctx": {"count": n}})

        def boot() -> None:
            ctx.engine.load()
            if ctx.engine.ready:
                ctx.mgr.start_workers()

        threading.Thread(target=boot, name="av-model-loader", daemon=True).start()

        async def cleaner() -> None:
            while True:
                await asyncio.sleep(s.cleanup_interval_seconds)
                try:
                    await to_thread.run_sync(ctx.mgr.sweep)
                except Exception:
                    log.exception("cleanup failed")

        task = asyncio.create_task(cleaner())
        yield
        task.cancel()
        await to_thread.run_sync(ctx.mgr.stop)
        ctx.store.close()

    app = FastAPI(title="AstroVerity API", version=s.version, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.ctx = ctx
    router = APIRouter(prefix="/api/v1")

    # ------------------------------------------------------------------ routes
    @router.get("/health")
    def health() -> JSONResponse:
        e = ctx.engine
        status = "ok" if e.ready else ("error" if e.load_error else "loading")
        body = {"status": status, "version": s.version, "engine": e.name, "model_loaded": bool(e.ready), "device": e.device}
        return JSONResponse(body, status_code=503 if e.load_error else 200)

    @router.post("/jobs", status_code=202)
    async def create_job(files: list[UploadFile] = File(...), mode: str = Form("single"), options: str = Form("{}")) -> dict:
        if mode not in ("single", "stack"):
            raise ApiError(400, "mode must be 'single' or 'stack'.")
        try:
            opts = JobOptions.model_validate(json.loads(options or "{}"))
        except (json.JSONDecodeError, ValidationError):
            raise ApiError(
                400,
                'options must be a JSON object like {"remove_trails": true, "flatten_background": true, "blind_noise": false}.',
            ) from None
        if not files or len(files) > s.max_files:
            raise ApiError(400, f"Send between 1 and {s.max_files} files.")
        if mode == "stack" and len(files) < 2:
            raise ApiError(400, "Stack mode needs at least two frames.")
        job_id = uuid.uuid4().hex
        jdir = ctx.mgr.job_dir(job_id)
        ctx.mgr.uploading.add(job_id)
        try:
            return await _accept(job_id, jdir, files, mode, opts)
        except BaseException:
            shutil.rmtree(jdir, ignore_errors=True)
            raise
        finally:
            ctx.mgr.uploading.discard(job_id)

    async def _accept(job_id: str, jdir: Path, files: list[UploadFile], mode: str, opts: JobOptions) -> dict:
        indir = jdir / "in"
        await to_thread.run_sync(lambda: indir.mkdir(parents=True, exist_ok=True))
        saved: list[Path] = []
        names: list[str] = []
        total, file_cap, total_cap = 0, s.max_file_mb * 1024 * 1024, s.max_upload_mb * 1024 * 1024
        for i, uf in enumerate(files):
            ext = validation.check_extension(uf.filename)
            dest = indir / f"frame_{i:03d}{ext}"  # server-chosen name: the client's filename is never used on disk
            size = 0
            with dest.open("wb") as fh:
                while chunk := await uf.read(1 << 20):
                    size += len(chunk)
                    total += len(chunk)
                    if size > file_cap:
                        raise ApiError(413, f"{validation._display(uf.filename or '')} is larger than {s.max_file_mb} MB.")
                    if total > total_cap:
                        raise ApiError(413, f"Upload larger than {s.max_upload_mb} MB.")
                    await to_thread.run_sync(fh.write, chunk)
            saved.append(dest)
            names.append(validation._display(uf.filename or "frame"))
        use = saved if mode == "stack" else saved[:1]

        def check() -> tuple[int, int]:
            infos = [
                validation.inspect_fits(
                    p,
                    names[saved.index(p)],
                    max_megapixels=s.max_megapixels,
                    expected_shape=ctx.engine.expected_shape,
                    profile_pattern=ctx.engine.pattern,
                )
                for p in saved
            ]
            if mode == "stack" and len({(i.width, i.height) for i in infos}) != 1:
                raise ApiError(400, "All frames in a stack must have identical dimensions.")
            return infos[0].width, infos[0].height

        w, h = await to_thread.run_sync(check)
        est = estimate_job_bytes(mode, len(use), w, h)
        if est > s.max_job_memory_gb * GiB:
            k = max_frames_for(w, h, int(s.max_job_memory_gb * GiB))
            hint = f"Use at most {k} frames." if k >= 2 else "Frames of this size cannot be processed within the limit."
            raise ApiError(
                413,
                f"This job needs about {est / GiB:.1f} GB of memory ({len(use)} frame(s) at {w}×{h}); the "
                f"limit is {s.max_job_memory_gb:g} GB. {hint}",
            )
        if est > ctx.mgr.budget.total:
            raise ApiError(413, "This job needs more memory than the server has available. Use fewer frames.")
        skipped = skipped_stages(mode, opts.remove_trails, opts.flatten_background)
        # single mode processes the first file only; the engine adds a report note when extra files were sent
        spec = JobSpec(
            job_id=job_id,
            mode=mode,
            files=saved,
            display_names=names,
            remove_trails=opts.remove_trails,
            flatten_background=opts.flatten_background,
            blind_noise=opts.blind_noise,
            est_bytes=est,
            input_bytes=total,
        )
        ctx.store.insert(
            job_id=job_id,
            status="queued",
            stage="upload",
            progress=0.0,
            stages=initial_stages(skipped),
            mode=mode,
            n_files=len(saved),
            input_bytes=total,
            expires=time.time() + s.job_ttl_seconds,
        )
        try:
            ctx.mgr.enqueue(spec)
        except ApiError:
            ctx.store.delete(job_id)
            raise
        return {"job_id": job_id}

    @router.get("/jobs/{job_id}")
    def get_job(job_id: str) -> dict:
        row = ctx.store.get(job_id) if JOB_ID.match(job_id) else None
        if row is None:
            raise ApiError(404, "Unknown job.")
        return _job_view(row)

    @router.delete("/jobs/{job_id}", status_code=204)
    def delete_job(job_id: str) -> Response:
        if not JOB_ID.match(job_id) or not ctx.mgr.delete(job_id):
            raise ApiError(404, "Unknown job.")
        return Response(status_code=204)

    @router.get("/files/{job_id}/{name}")
    def get_file(job_id: str, name: str) -> FileResponse:
        if not JOB_ID.match(job_id) or name not in SERVED:
            raise ApiError(404, "File not found.")
        row = ctx.store.get(job_id)
        if row is None or row["status"] != "done":
            raise ApiError(404, "File not found.")
        base = (s.jobs_dir / job_id / "out").resolve()
        path = (base / name).resolve()
        if base not in path.parents or not path.is_file():
            raise ApiError(404, "File not found.")
        disp = f'attachment; filename="astroverity_{name}"' if name.endswith(".fits") else "inline"
        return FileResponse(
            path, media_type=SERVED[name], headers={"Cache-Control": "private, max-age=3600", "Content-Disposition": disp}
        )

    @router.get("/metrics")
    def verification_metrics() -> JSONResponse:
        """Verification results measured by the training notebook; served verbatim, never computed here."""
        proj = s.project_dir
        found: dict[str, Any] = {}
        for key, fname in REPORT_FILES.items():
            for folder in ("reports", "calib"):
                p = proj / folder / fname if proj else None
                if p and p.is_file():
                    try:
                        found[key] = json.loads(p.read_text())
                    except (OSError, ValueError):
                        log.warning("unreadable report file", extra={"ctx": {"file": fname}})
                    break
        if not found:
            raise ApiError(404, "No verification reports are available on this server.")
        return JSONResponse(_clean_json(found), headers={"Cache-Control": "public, max-age=300"})

    app.include_router(router)

    @app.get("/metrics/prom", include_in_schema=False)
    def prom() -> Response:
        return Response(ctx.metrics.render(), media_type="text/plain; version=0.0.4")

    # ------------------------------------------------------------------ errors (never leak paths or traces)
    @app.exception_handler(ApiError)
    async def _api(_: Request, e: ApiError) -> JSONResponse:
        return JSONResponse({"detail": e.detail}, status_code=e.status, headers=e.headers)

    @app.exception_handler(RequestValidationError)
    async def _val(_: Request, e: RequestValidationError) -> JSONResponse:
        fields = sorted({str(x["loc"][-1]) for x in e.errors() if x.get("loc")})
        return JSONResponse({"detail": f"Invalid request: check {', '.join(fields) or 'the form fields'}."}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException) -> JSONResponse:
        return JSONResponse({"detail": scrub(str(e.detail))}, status_code=e.status_code, headers=getattr(e, "headers", None))

    @app.exception_handler(Exception)
    async def _any(_: Request, e: Exception) -> JSONResponse:
        log.exception("unhandled error")
        return JSONResponse({"detail": "Internal server error."}, status_code=500)

    # ------------------------------------------------------------------ middleware (last added = outermost)
    app.add_middleware(Guard, settings=s, manager=ctx.mgr, metrics=ctx.metrics, limiter=ctx.limiter, engine=ctx.engine)
    if s.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(s.cors_origins),
            allow_methods=["GET", "POST", "DELETE"],
            allow_headers=["Authorization", "Content-Type", "X-API-Key"],
            expose_headers=["Retry-After"],
        )
    app.add_middleware(SecurityHeaders)
    return app


def app_factory() -> FastAPI:  # uvicorn --factory av_api.main:app_factory
    return create_app()
