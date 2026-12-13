<div align="center">

# 🔭 AstroVerity

**Verifiable AI cleanup for night-sky images.**
Removes noise, satellite trails and background glow, and shows proof that it never invents detail.

[Quick start](#-quick-start) · [How it works](#-how-it-works) · [Using the app](#-using-the-app) · [API](#-api-at-a-glance) · [Testing](#-testing) · [Deploy](#-deployment) · [Troubleshooting](#-troubleshooting)

</div>

---

## ✨ Highlights

| | |
|---|---|
| 🧪 **Physics-first** | Calibrated on a measured Poisson-Gaussian noise model of one camera; the network works in a variance-stabilised domain. |
| 🗺️ **Trust map** | Every output pixel is colour-coded: 🟩 measured · 🟦 cleaned · 🟥 repaired · 🟨 uncertain. |
| 📏 **Only measured numbers** | The Trust Lab shows results measured by the training notebook. Nothing is estimated, edited or filled in. |
| ⚡ **GPU light table** | The web Studio is a custom WebGL2 viewer. A built-in *Preview engine* runs fully in the browser with no upload. |
| 🛡️ **Production backend** | FastAPI service with a job queue, real per-stage progress, cancellation, limits, rate limiting, metrics and Docker images (CPU and CUDA). |

## 🧭 How it works

```mermaid
flowchart LR
    NB["📓 AstroVerity_Training.ipynb<br/>(Colab)"] -->|"writes"| PROJ[("AstroVerity project folder<br/>src/ · export/ · calib/ · reports/")]
    PROJ -->|"mounted read-only"| API
    subgraph Docker["docker compose"]
      WEB["🌐 frontend<br/>React + WebGL2 + nginx"] -->|"/api/v1 (same origin)"| API["⚙️ astroverity-api<br/>FastAPI · queue · SQLite"]
    end
    USER(["👩‍🔬 Browser"]) --> WEB
    API -->|"AstroVerity pipeline"| OUT["before · after · trust map<br/>uncertainty · cleaned FITS · report"]
```

1. **Train** with the notebook. It writes the library, the model, the camera profile, calibration masters and the measured verification reports.
2. **Serve** with `astroverity-api`, which runs the trained model behind a fixed HTTP contract.
3. **Use** the web app. With no backend it still works in Preview mode; with the backend the chip in the top-right turns green: **AI engine online**.

## 📁 Repository structure

```text
.
├── AstroVerity_Training.ipynb     Colab notebook: calibration, training, verification
├── docker-compose.yml             web + API in one command (profiles: cpu · gpu · demo)
├── frontend/                      React 19 + TypeScript + Vite web app
│   ├── src/                       Studio, Trust Lab, Learn, Plates, Settings
│   ├── tests/                     unit tests (+ live contract test against a running API)
│   ├── e2e/                       browser end-to-end suite
│   ├── reference_api/             tiny stub backend for UI development only
│   └── nginx.conf                 gzip, CSP, 2 GB uploads, /api proxy
└── astroverity-api/               production inference service
    ├── src/av_api/                app, job engine, validation, security, engines
    ├── library_patch/             backward-compatible patch for the trained library (progress hooks, background.png, raw-only input)
    ├── tests/                     64 tests (contract, failures, security, job engine, real library code)
    ├── scripts/                   benchmark.py · check_onnx_parity.py
    ├── docs/                      PERFORMANCE.md · TEST_RESULTS.md
    └── Dockerfile                 multi-stage, non-root, targets: cpu · cuda
```

## 🚀 Quick start

Requirements: Node **20.19+ / 22.12+**, Python **3.12**, Docker (optional).

### A. Web app only (no backend, nothing uploaded)

```bash
cd frontend
npm ci
npm run dev                  # http://localhost:5173  (chip: "Preview engine")
```

Open **Studio → Stack · 8 frames → Clean this sky**.

### B. Try the full flow without the model (development engine)

```bash
# terminal 1: API with the plumbing-only engine (labelled "astroverity-fake", NOT the trained model)
cd astroverity-api
pip install -r requirements.txt
AV_ENV=development AV_ENGINE=fake PYTHONPATH=src uvicorn av_api.main:app_factory --factory --port 8000

# terminal 2: frontend pointed at it
cd frontend
printf "VITE_API_MODE=auto\nVITE_DEV_BACKEND=http://127.0.0.1:8000\n" > .env.local
npm run dev                  # chip turns green: "AI engine online"
```

### C. Real model

1. Run `AstroVerity_Training.ipynb` in Colab and download the resulting project folder (it contains `src/`, `export/`, `calib/`, `reports/`).
2. Patch the library once: `cp -r astroverity-api/library_patch/astroverity/* <project>/src/astroverity/`
3. Start the stack:

```bash
export ASTROVERITY_PROJECT_DIR=/absolute/path/to/AstroVerity
docker compose --profile cpu up --build      # or: --profile gpu
open http://localhost:8080
```

Without Docker:

```bash
export ASTROVERITY_PROJECT=/absolute/path/to/AstroVerity
export PYTHONPATH=$ASTROVERITY_PROJECT/src:astroverity-api/src
pip install -r astroverity-api/requirements.txt torch
uvicorn av_api.main:app_factory --factory --port 8000
curl http://127.0.0.1:8000/api/v1/health     # wait for "model_loaded": true
```

## 🖥️ Using the app

| Page | What it does |
|---|---|
| **Studio** | Drop raw FITS frames, choose *Single* or *Stack*, press **Clean this sky**. Compare before/after, switch to the **Trust map** or **Uncertainty** view, read the report, download the cleaned FITS. |
| **Trust Lab** | Charts and tables from the notebook's verification (copy the four report JSON files into `frontend/public/data/`, or load them on the page). Empty until you do; it never shows unmeasured numbers. |
| **Plates** | Results saved on your device (IndexedDB); reopen them in the viewer later. |
| **Learn · Settings** | Field guide; engine selection (Automatic / Preview / AI backend), language, display. |

**What the trained model accepts:** raw Bayer-mosaic FITS (`.fit/.fits/.fts`) from the camera it was trained on (ZWO ASI533MC Pro, 3008×3008) with a recognised `BAYERPAT`. Stacks need 2 to 60 frames of identical size.

> **Phone photos, PNG and JPG are rejected by the AI backend** with an explanation. They are display-referred RGB, not raw sensor data, and running them through the raw model would give confident but meaningless output. They still work in the browser-only Preview engine.

## 🔌 API at a glance

Base path `/api/v1`, snake_case JSON. Full reference and all settings: [`astroverity-api/README.md`](astroverity-api/README.md).

| Endpoint | Purpose |
|---|---|
| `GET /health` | `{status, version, engine, model_loaded, device}`; `model_loaded` is true only after a warm-up pass |
| `POST /jobs` | multipart `files` (1 to 60), `mode`, `options`; returns `202 {job_id}` |
| `GET /jobs/{id}` | status, stage, real progress, per-stage state, result and report (polled every 0.7 s) |
| `DELETE /jobs/{id}` | cancel and delete (`204`) |
| `GET /files/{id}/{name}` | `before.png` `after.png` `provenance.png` `uncertainty.png` `background.png` `cleaned.fits` `report.json` |
| `GET /metrics` | the notebook's measured verification results, served verbatim |
| `GET /metrics/prom` | Prometheus metrics: queue depth, durations, failures, memory |

Stages: `upload → calibrate → align → noise → denoise → trails → background → verify`. Errors are `{"detail": "…"}` with 400 / 401 / 404 / 413 / 415 / 429 / 503 (`Retry-After` on 429 and 503).

## 🧪 Testing

| Suite | Command | Result in this release |
|---|---|---|
| Backend (contract, failures, security, queue, real library code) | `cd astroverity-api && pip install -r requirements-dev.txt && pytest` | **64 passed** |
| Frontend unit tests | `cd frontend && npm ci && npm test` | **20 passed** |
| Frontend production build | `npm run build` | no errors |
| Frontend ↔ live API contract | `AV_LIVE_URL=http://127.0.0.1:8000 npx vitest run tests/live.integration.test.ts` | **5 passed** against the running service |
| Browser end-to-end | `npm run build && npm run e2e` (`E2E_ONLY=3` for one section) | sections 1 and 2 pass on a software rasteriser (31 checks) |

Not yet run: the golden test against the **trained** weights, ONNX parity, GPU timings (`astroverity-api/docs/PERFORMANCE.md` is a fill-in template), e2e sections 3 to 5 and the real-data acceptance run. These need the model files, real frames and a GPU browser. Details: [`astroverity-api/docs/TEST_RESULTS.md`](astroverity-api/docs/TEST_RESULTS.md).

### Real-data acceptance checklist

- [ ] `curl …/health` shows `"model_loaded": true`; the chip says **AI engine online**
- [ ] Single frame: stages advance, Trust map is mostly blue with a small yellow and red share, downloaded FITS opens in Siril or Astropy
- [ ] Stack of 10 or more: `frames` equals the number uploaded, a satellite frame is reported, result is cleaner than one frame
- [ ] A PNG and a corrupt FITS give a readable error in the Studio
- [ ] Cancel mid-run stops the job and the UI returns to ready
- [ ] Save, reload, open from **Plates**: same images
- [ ] Trust Lab shows the notebook's real numbers (do not edit them; report anything that looks wrong)
- [ ] Record the processing time of each case

## 🌍 Deployment

| Option | How |
|---|---|
| **Docker (recommended)** | `docker compose --profile cpu\|gpu up --build`. The API image runs as a non-root user on a read-only filesystem; only `/data` is writable; the project folder is mounted read-only at `/project`. |
| **Static frontend** | `npm run build`, upload `frontend/dist/` to any static host. Set `VITE_API_MODE=auto` and `VITE_API_BASE=https://your-api/api/v1` at build time and allow the site origin with `AV_CORS_ORIGINS` (it applies to `/files/…` too). Without a backend it runs in Preview mode. |
| **Free API hosting** | An always-free cloud VM running the CPU image. CPU inference of full-size frames is slow and RAM bounds the stack size; see the honest limits in `astroverity-api/README.md`. |

Upload limits must line up: API `AV_MAX_UPLOAD_MB` (default **2048**) below nginx `client_max_body_size` (**2100m** in `frontend/nginx.conf`). A raw 40-frame stack is about 1.4 GB.

## 🛡️ Trust principles

- Never fabricate a metric: `/metrics` and the Trust Lab show only what the notebook measured.
- The report says what it cannot know: the provenance map has no *measured* class yet, so `pixels_measured_pct` is 0 and the note says why.
- Anything that cannot be processed honestly is rejected with a reason, not silently degraded.
- Result links are unguessable and expire; uploads are never executed and are deleted after processing.

## 🩺 Troubleshooting

| Symptom | Check |
|---|---|
| Chip says *Preview engine* | API not running or unreachable. Open `/api/v1/health`; set Settings → Engine → AI backend and press *Test connection*. |
| Chip says *Engine offline* | Engine is forced to *AI backend* but the API is down. Start it or switch to Automatic. |
| `model_loaded` is false | Read the API log: usually a missing `export/astroverity_model.pt`, `camera_profile.json` or `calib/calibration.npz`, or the library patch was not applied. |
| Upload rejected with 413 | Raise `AV_MAX_UPLOAD_MB` and nginx `client_max_body_size`, or send fewer frames (the message states the memory-based limit). |
| 400 about Bayer pattern or size | The file is not a raw mosaic from the calibrated camera. |
| 415 for PNG/JPG | By design (see above). |
| Images fail to load with CORS errors | API and site are on different origins. Use the nginx proxy or add the origin to `AV_CORS_ORIGINS`. |
| "Studio needs WebGL2" | Use current Chrome or Edge with hardware acceleration enabled. |
| Trust Lab is empty | Copy the four report JSON files into `frontend/public/data/` (see the Trust Lab page). |
| 503 with `Retry-After` | Queue full or model still loading; retry after the stated delay. |

## ⚠️ Known limits

- Single-node backend: SQLite state, in-memory queue and rate limiter, one Uvicorn worker process.
- One supported camera and calibration; other sizes and Bayer patterns are rejected.
- The memory estimate used for admission is a model, not a guarantee; calibrate it with `scripts/benchmark.py`.
- Stack mode always rejects satellite trails; the option only controls single frames (a report note says so).
- Real-model performance numbers are not yet measured (see Testing).
