# AstroVerity API

Production inference service for the AstroVerity night-sky restoration model. It serves the `/api/v1` contract the web
frontend already speaks, so the frontend needs no changes.

## Quick start

```bash
# 1. patch the library once (adds progress hooks, background.png, strict raw-only input)
cp -r library_patch/astroverity/* /path/to/project/src/astroverity/

# 2. run (project folder holds export/, calib/, reports/, src/)
export ASTROVERITY_PROJECT=/path/to/project PYTHONPATH=/path/to/project/src:src
pip install -r requirements.txt torch          # CPU or CUDA build of torch
uvicorn av_api.main:app_factory --factory --port 8000

# or with Docker (frontend + API): use the repository-root docker-compose.yml
#   docker compose --profile cpu up --build        (GPU: --profile gpu)
```

`/health` always answers `status: "ok"` (503 `error` only if loading failed); `model_loaded` is `true` only after the model is loaded and a warm-up pass has run; jobs submitted earlier get 503 + `Retry-After`.

## API (base `/api/v1`, JSON is snake_case)

| Endpoint | Behaviour |
|---|---|
| `GET /health` | `{status, version, engine, model_loaded, device}` (503 if the model failed to load) |
| `POST /jobs` | multipart `files` (1..60), `mode` single\|stack, `options` JSON `{remove_trails, flatten_background, blind_noise}` -> `202 {job_id}` |
| `GET /jobs/{id}` | job object (status queued\|running\|done\|failed, stage, progress, stages, result) |
| `DELETE /jobs/{id}` | cancels if running, deletes files, `204` |
| `GET /files/{id}/{name}` | `before.png after.png provenance.png uncertainty.png background.png cleaned.fits report.json` |
| `GET /metrics` | verification reports measured by the notebook (`summary`, `metrics`, `equivalent_frames`, `calibration_report`), served verbatim; missing files are omitted, NaN becomes null |
| `GET /metrics/prom` (root, not under `/api/v1`) | Prometheus: queue depth, running jobs, job/stage duration, failures, rejections, peak RSS, GPU memory |

Errors are `{"detail": "..."}`: 400 bad input, 401 bad key, 404 unknown id/file, 413 too large, 415 unsupported type,
429 rate limited, 503 queue full / loading / shutting down (both 429 and 503 carry `Retry-After`). Stage ids in order:
`upload calibrate align noise denoise trails background verify`; `align` is skipped for single frames, `trails` /
`background` when the option is off (in stack mode the library always rejects trails; a report note says so). Provenance PNG: green measured, blue cleaned, red repaired, yellow uncertain.

## Behaviour worth knowing

* **Input is raw Bayer FITS only** (`.fit/.fits/.fts`). Validated by content: `SIMPLE` magic, 2-D, even dimensions, size
  not truncated, `BAYERPAT` (with `XBAYROFF/YBAYROFF`) equal to the camera profile's pattern, dimensions equal to the
  calibration (3008x3008 for the ASI533MC Pro), identical sizes within a stack, megapixel / file / request / memory caps.
* **Phone photos, PNG, JPG: rejected with 415 and an explanation.** They are display-referred RGB, not raw; running them
  through the raw model would produce confident but meaningless output. (Decision: option 1 from the brief. The
  uploaded library copy silently accepted RGB data; the patch makes `read_light` strict.) An experimental RGB path
  can be added later as `engine: astroverity-experimental` with an explicit `report.notes` warning.
* **Single mode** processes the first file and says so in `report.notes` if more were sent. **Stack mode** always rejects trails.
* **Provenance "measured" is 0%** (the library has no such class), stated in `report.notes`. Noise model, Bayer pattern
  and calibration flags come from `camera_profile.json`; if dark/flat are switched off there, the report says so.
* Inputs are deleted when processing ends; results expire after the TTL; restarts mark in-flight jobs `failed` with the error `interrupted by restart`.

## Configuration (environment variables; defaults shown)

| Variable | Default | Meaning |
|---|---|---|
| `ASTROVERITY_PROJECT` | (required) | project folder, mounted read-only at `/project` in Docker |
| `ASTROVERITY_DEVICE` | `auto` | `auto`, `cpu`, `cuda` (fp16/bf16 only on GPU) |
| `AV_ENV` | `production` | `development` allows `AV_ENGINE=fake` and `AV_CORS_ORIGINS=*` |
| `AV_DATA_DIR` | `./data` (`/data` in Docker) | SQLite + job files (the only writable path) |
| `AV_MAX_FILES` / `AV_MAX_UPLOAD_MB` / `AV_MAX_FILE_MB` | 60 / 2048 / 200 | upload limits (raw stacks are ~1.4 GB; nginx `client_max_body_size` must be higher, the bundled config uses 2100m) |
| `AV_MAX_MEGAPIXELS` | 16 | per frame |
| `AV_MAX_JOB_MEMORY_GB` / `AV_MEMORY_BUDGET_GB` | 8 / 80% of free RAM | per-job estimate cap / all running jobs |
| `AV_WORKERS` | 1 on GPU; CPU: RAM budget / 3 GB, max 4 | worker threads |
| `AV_QUEUE_MAX` | 8 | waiting jobs before 503 |
| `AV_JOB_TTL_SECONDS` / `AV_CLEANUP_INTERVAL_SECONDS` | 86400 / 60 | result lifetime / sweep period |
| `AV_RETRY_AFTER_SECONDS` / `AV_SHUTDOWN_GRACE_SECONDS` | 30 / 30 | |
| `AV_CORS_ORIGINS` (alias `AV_CORS`) | empty | comma-separated; `*` refused in production. Applies to `/files/...` too, because the frontend fetches result images with `fetch()`; same-origin through nginx needs none |
| `AV_API_KEY` | unset | enables `Authorization: Bearer` / `X-API-Key` on everything except `/health` and `/files` |
| `AV_RATE_LIMIT_JOBS_PER_MIN` / `AV_RATE_LIMIT_REQUESTS_PER_MIN` | 10 / 1200 | per IP |
| `AV_TRUST_PROXY` | false | trust the right-most `X-Forwarded-For` hop (set true behind nginx only) |
| `AV_USE_ONNX` / `AV_ONNX_TOLERANCE` | false / 1e-3 | CPU ONNX path, enabled only if a startup parity check passes |
| `AV_LOG_LEVEL` | INFO | JSON logs with `job_id`, `stage_seconds`, `input_bytes`, `device`, `peak_rss_mb` |

**API key and the browser frontend:** browsers can't attach headers to `<img>` or the frontend's fetches. If you enable
`AV_API_KEY`, have nginx add it: `proxy_set_header Authorization "Bearer <key>";` in the `/api/` location. Result URLs
(`/files/...`) are unauthenticated capability links: 128-bit random ids that expire with the TTL.

## Deployment

Docker is the baseline (`Dockerfile` targets `cpu` and `cuda`; non-root, read-only root filesystem, `/data` only
writable, project mounted read-only). **Free hosting path:** an Oracle Cloud always-free Ampere/AMD VM (up to 4 cores /
24 GB on Arm, x86 micro shapes have 1 GB and are too small), run `docker compose --profile cpu up -d`, put Caddy/Cloudflare in front for TLS.
Honest limits: CPU only (a 3008x3008 frame will take minutes, not seconds; measure with `scripts/benchmark.py`), the
24 GB cap bounds stack size, cold start is the model load + warm-up (`/health` shows when it's ready), idle VMs on free
tiers can be reclaimed, and Hugging Face Spaces free CPU (16 GB) is only viable with the ONNX single-frame path and
smaller stacks. Verify current free-tier terms before relying on either.

## Development

```bash
pip install -r requirements-dev.txt && pytest          # 64 tests; no torch or weights needed
ruff check src tests && mypy src
AV_ENV=development AV_ENGINE=fake uvicorn av_api.main:app_factory --factory   # plumbing-only engine, labelled astroverity-fake
# check the real frontend client against it:  cd ../frontend && AV_LIVE_URL=http://127.0.0.1:8000 npx vitest run tests/live.integration.test.ts
```

## Known limits

* Real-model golden/parity/GPU tests and `docs/PERFORMANCE.md` numbers need the trained weights (see `docs/TEST_RESULTS.md`).
* Single node: SQLite state, in-memory rate limiter and queue. Use one uvicorn worker process (the Docker default); multi-node would need Redis.
* Process peak RSS in logs is process-wide, not per job when several run concurrently.
* The memory estimate is a model, not a guarantee; calibrate it with the benchmark script.
* Only the camera/calibration the model was trained on is supported; other sizes or Bayer patterns are rejected.
* The frontend's `live.ts` hardcodes `engine: 'astroverity'`; `report.notes` is therefore the channel for honesty messages.
