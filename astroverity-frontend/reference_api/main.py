"""AstroVerity reference API (FastAPI). Implements the contract the web app expects under /api/v1.

Run:  uvicorn main:app --host 0.0.0.0 --port 8000
Real model:  ASTROVERITY_PROJECT=/path/to/Cosmothon/AstroVerity PYTHONPATH=/path/to/Cosmothon/AstroVerity/src uvicorn main:app
"""
from __future__ import annotations

import json
import os
import shutil
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from engines import make_engine

VERSION = "1.0.0"
DATA = Path(os.environ.get("AV_DATA_DIR", "./data")).resolve()
MAX_FILES = int(os.environ.get("AV_MAX_FILES", "60"))
MAX_MB = int(os.environ.get("AV_MAX_UPLOAD_MB", "500"))
TTL = int(os.environ.get("AV_JOB_TTL_SECONDS", "86400"))
STAGES = ["upload", "calibrate", "align", "noise", "denoise", "trails", "background", "verify"]
ALLOWED = {".fit", ".fits", ".fts", ".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff"}

app = FastAPI(title="AstroVerity reference API", version=VERSION)
app.add_middleware(CORSMiddleware, allow_origins=os.environ.get("AV_CORS", "*").split(","), allow_methods=["*"], allow_headers=["*"])
engine = make_engine()
pool = ThreadPoolExecutor(max_workers=int(os.environ.get("AV_WORKERS", "1")))
JOBS: dict[str, dict] = {}
LOCK = threading.Lock()


def _stages(current: str | None, done: bool = False, skipped: tuple[str, ...] = ()) -> list[dict]:
    idx = STAGES.index(current) if current in STAGES else -1
    out = []
    for i, s in enumerate(STAGES):
        st = "skipped" if s in skipped else "done" if (done or i < idx) else "running" if i == idx else "pending"
        out.append({"id": s, "status": st})
    return out


def _run(job_id: str, files: list[Path], mode: str, options: dict) -> None:
    job = JOBS[job_id]
    skipped = tuple(s for s, skip in (("align", mode != "stack"), ("trails", not options.get("remove_trails", True)), ("background", not options.get("flatten_background", True))) if skip)

    def progress(stage: str, p: float) -> None:
        with LOCK:
            job.update(status="running", stage=stage, progress=p, stages=_stages(stage, skipped=skipped))

    try:
        t0 = time.time()
        res = engine.run(files, mode, options, DATA / job_id / "out", progress)
        res["report"]["seconds"] = round(time.time() - t0, 2)
        base = f"/api/v1/files/{job_id}"
        f = res["files"]
        result = dict(width=res["width"], height=res["height"], engine=res["engine"], report=res["report"],
                      before_url=f"{base}/{f['before']}", after_url=f"{base}/{f['after']}", provenance_url=f"{base}/{f['provenance']}", uncertainty_url=f"{base}/{f['uncertainty']}")
        if "fits" in f:
            result["fits_url"] = f"{base}/{f['fits']}"
        with LOCK:
            job.update(status="done", stage="verify", progress=1.0, stages=_stages("verify", done=True, skipped=skipped), result=result)
    except Exception as e:  # report any engine failure to the client instead of crashing the worker
        with LOCK:
            job.update(status="failed", error=str(e))


def _gc() -> None:
    now = time.time()
    for jid in [j for j, v in JOBS.items() if now - v["created"] > TTL]:
        JOBS.pop(jid, None)
        shutil.rmtree(DATA / jid, ignore_errors=True)


@app.get("/api/v1/health")
def health() -> dict:
    return {"status": "ok", "version": VERSION, "engine": engine.name, "model_loaded": engine.name == "astroverity", "device": os.environ.get("ASTROVERITY_DEVICE", "auto")}


@app.post("/api/v1/jobs", status_code=202)
async def create_job(files: list[UploadFile] = File(...), mode: str = Form("single"), options: str = Form("{}")) -> dict:
    if mode not in ("single", "stack"):
        raise HTTPException(400, "mode must be 'single' or 'stack'")
    if not files or len(files) > MAX_FILES:
        raise HTTPException(400, f"send between 1 and {MAX_FILES} files")
    if mode == "stack" and len(files) < 2:
        raise HTTPException(400, "stack mode needs at least two files")
    try:
        opts = json.loads(options or "{}")
    except json.JSONDecodeError:
        raise HTTPException(400, "options must be JSON")
    _gc()
    job_id = uuid.uuid4().hex
    folder = DATA / job_id / "in"
    folder.mkdir(parents=True, exist_ok=True)
    saved: list[Path] = []
    total = 0
    for i, uf in enumerate(files):
        ext = Path(uf.filename or "").suffix.lower()
        if ext not in ALLOWED:
            shutil.rmtree(DATA / job_id, ignore_errors=True)
            raise HTTPException(415, f"unsupported file type: {uf.filename}")
        dest = folder / f"{i:03d}_{Path(uf.filename or 'frame').name}"
        with dest.open("wb") as fh:
            while chunk := await uf.read(1 << 20):
                total += len(chunk)
                if total > MAX_MB * 1024 * 1024:
                    shutil.rmtree(DATA / job_id, ignore_errors=True)
                    raise HTTPException(413, f"upload larger than {MAX_MB} MB")
                fh.write(chunk)
        saved.append(dest)
    JOBS[job_id] = dict(job_id=job_id, status="queued", stage="upload", progress=0.0, stages=_stages("upload"), created=time.time())
    pool.submit(_run, job_id, saved, mode, opts)
    return {"job_id": job_id}


@app.get("/api/v1/jobs/{job_id}")
def get_job(job_id: str) -> dict:
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    with LOCK:
        return {k: v for k, v in job.items() if k != "created"}


@app.delete("/api/v1/jobs/{job_id}", status_code=204)
def delete_job(job_id: str) -> None:
    JOBS.pop(job_id, None)
    shutil.rmtree(DATA / job_id, ignore_errors=True)


@app.get("/api/v1/files/{job_id}/{name}")
def get_file(job_id: str, name: str):
    p = (DATA / job_id / "out" / name).resolve()
    if DATA not in p.parents or not p.is_file():
        raise HTTPException(404, "file not found")
    return FileResponse(p, headers={"Cache-Control": "private, max-age=3600"})
