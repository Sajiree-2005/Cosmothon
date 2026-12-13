<div align="center">

# AstroVerity

**Verifiable AI-powered restoration for astronomical night-sky images.**

AstroVerity reduces sensor noise, identifies and removes satellite trails, and corrects background glow in raw astronomical images. Alongside the restored image, it provides provenance and uncertainty visualizations so users can inspect how the output was produced.

[Features](#features) · [Architecture](#architecture) · [Project structure](#project-structure) · [Local setup](#local-setup) · [Using the application](#using-the-application) · [API](#api) · [Troubleshooting](#troubleshooting)

</div>

---

## Overview

Astronomical images can contain sensor noise, uneven background illumination, and satellite trails. Aggressive image enhancement can make an image look cleaner while also changing or inventing details. AstroVerity is designed to make restoration more inspectable: it produces a cleaned image together with visual evidence about pixel provenance and uncertainty.

The project consists of a browser-based image workspace and a Python inference service. The frontend also includes a browser-only Preview engine, so the interface can be explored without starting the trained-model backend.

## Features

- **AI image restoration:** runs the trained AstroVerity model on supported raw Bayer-mosaic FITS images.
- **Single-frame and stack processing:** process one exposure or a collection of compatible frames.
- **Satellite-trail handling:** trail rejection is available in the trained-model pipeline; stack processing performs trail rejection as part of the stack workflow.
- **Background correction:** optionally flatten large-scale background glow.
- **Provenance visualization:** inspect pixels classified by the pipeline as cleaned, repaired, or uncertain.
- **Uncertainty visualization and reports:** review uncertainty information and processing details alongside the output.
- **FITS output:** download the restored result in FITS format.
- **Local results library:** save and revisit results in the browser using IndexedDB.
- **Learning and verification pages:** explore the processing concepts and load measured verification reports produced by the training workflow.
- **English and Hindi interface:** switch the application language in Settings.

## Architecture

```mermaid
flowchart LR
    U[User] --> FE[React + TypeScript frontend\nVite + WebGL2]
    FE -->|HTTP /api/v1| API[FastAPI inference API]
    API --> JOB[Job manager + SQLite]
    API --> MODEL[Trained AstroVerity library\nPyTorch model + calibration]
    MODEL --> RESULT[Restored FITS + preview images\nprovenance + uncertainty + report]
    RESULT --> API --> FE
```

- **Frontend:** React, TypeScript, Vite, Zustand, WebGL2, and IndexedDB.
- **Backend:** FastAPI, Uvicorn, Python 3.12, and a job-processing service.
- **Inference:** the trained AstroVerity library and PyTorch model stored in a separate model project directory.
- **Job state and outputs:** SQLite and local files under the API data directory.

## Project structure

```text
.
├── AstroVerity_Training.ipynb       # Training, calibration, and verification workflow
├── frontend/                        # React + TypeScript web application
│   ├── src/
│   │   ├── pages/                   # Home, Studio, Trust Lab, Learn, Plates, Settings
│   │   ├── components/              # Shared interface components
│   │   ├── engine/                  # Browser Preview processing engine
│   │   ├── gl/                      # WebGL2 rendering and image workspace
│   │   └── api/                     # Frontend API client and result library
│   ├── public/data/                 # Optional measured verification reports
│   └── package.json
└── astroverity-api/                 # FastAPI inference service
    ├── src/av_api/                  # API, job manager, validation, and engines
    ├── library_patch/astroverity/   # Compatibility patch for trained library
    ├── tests/                       # Backend tests
    ├── scripts/                     # Benchmark and ONNX parity utilities
    └── requirements.txt
```

The trained model project is created by the training workflow and is not included in this source repository. Keep it in a separate directory. The API expects that directory to contain the trained library and its model/calibration assets.

## Local setup

The instructions below run the frontend and trained-model API directly on your computer. **Docker is not required.** Start with the Preview engine if you want to check the interface before configuring model inference.

### 1. Prerequisites

Install the following:

| Tool | Version / notes |
|---|---|
| Git | Recent version |
| Node.js | `20.19+` or `22.12+` |
| npm | Included with Node.js |
| Python | `3.12` |
| PyTorch | A build compatible with your CPU or CUDA setup |
| Model project | Your already-trained AstroVerity project directory |

Check the installed versions:

```bash
node --version
npm --version
python --version
```

### 2. Get the source code

```bash
git clone <your-repository-url>
cd Cosmothon-main
```

If you are working from the downloaded project archive, extract it and open a terminal in the extracted `Cosmothon-main` directory instead.

### 3. Start the frontend in Preview mode (optional)

This verifies that the web application and its browser-based Preview engine work independently of the trained model.

```bash
cd frontend
npm ci
npm run dev
```

Open <http://localhost:5173>. The application should start in Preview mode. This mode is useful for exploring the interface, but it is **not** the trained AstroVerity model and should not be used to validate trained-model results.

Leave this terminal running. To stop the frontend, press `Ctrl+C`.

### 4. Prepare the trained model project

Locate the directory produced by your training workflow. The directory passed to `ASTROVERITY_PROJECT` should have this general structure:

```text
AstroVerity/
├── src/
│   └── astroverity/
├── export/
│   └── ...                         # Exported model assets, if produced
├── calib/
│   ├── ...                         # Camera profile and calibration masters
│   └── calibration_report.json     # If generated
└── reports/
    ├── summary.json                # If generated
    ├── metrics.json                # If generated
    └── ...
```

The trained library and calibration files must already be present. The API loads the model from this directory; it does not train a model during startup.

The API also requires compatibility changes supplied in this repository. Apply them once to the trained library before starting the API.

**Windows PowerShell** (replace the path with your actual model-project path):

```powershell
$env:ASTROVERITY_PROJECT = "C:\path\to\AstroVerity"
New-Item -ItemType Directory -Force "$env:ASTROVERITY_PROJECT\src\astroverity" | Out-Null
Copy-Item -Path ".\astroverity-api\library_patch\astroverity\*" `
  -Destination "$env:ASTROVERITY_PROJECT\src\astroverity" -Recurse -Force
```

**macOS / Linux:**

```bash
export ASTROVERITY_PROJECT="/absolute/path/to/AstroVerity"
mkdir -p "$ASTROVERITY_PROJECT/src/astroverity"
cp -R astroverity-api/library_patch/astroverity/. "$ASTROVERITY_PROJECT/src/astroverity/"
```

Run the patch command from the repository root. It adds the progress callbacks and other compatibility updates expected by the API. If you update or replace the trained library later, reapply the patch and check that it is compatible before running inference.

### 5. Set up and start the backend

Open a **second terminal** at the repository root.

**Windows PowerShell:**

```powershell
cd astroverity-api
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip

# Install PyTorch first. This command installs the CPU build.
pip install torch --index-url https://download.pytorch.org/whl/cpu

# Install the API's remaining dependencies.
pip install -r requirements.txt

$env:ASTROVERITY_PROJECT = "C:\path\to\AstroVerity"
$env:PYTHONPATH = "$env:ASTROVERITY_PROJECT\src;$PWD\src"
$env:ASTROVERITY_DEVICE = "cpu"
uvicorn av_api.main:app_factory --factory --host 127.0.0.1 --port 8000
```

**macOS / Linux (CPU example):**

```bash
cd astroverity-api
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip

# Install PyTorch first. This command installs the CPU build.
pip install torch --index-url https://download.pytorch.org/whl/cpu

pip install -r requirements.txt
export ASTROVERITY_PROJECT="/absolute/path/to/AstroVerity"
export PYTHONPATH="$ASTROVERITY_PROJECT/src:$PWD/src"
export ASTROVERITY_DEVICE=cpu
uvicorn av_api.main:app_factory --factory --host 127.0.0.1 --port 8000
```

For NVIDIA GPU inference, install the PyTorch build matching the locally installed CUDA driver/runtime by following the selector at <https://pytorch.org/get-started/locally/>. Then set `ASTROVERITY_DEVICE=cuda`. Use `ASTROVERITY_DEVICE=auto` to let the library select an available device.

The first startup can take some time because the service loads the trained model and performs a warm-up pass. Keep the backend terminal open while using the application.

### 6. Connect the frontend to the backend

In a third terminal, from the repository root:

```bash
cd frontend
```

Create a file named `.env.local` in the `frontend` directory.

```dotenv
VITE_API_MODE=auto
VITE_API_BASE=/api/v1
VITE_DEV_BACKEND=http://127.0.0.1:8000
```

Then start (or restart) the frontend:

```bash
npm run dev
```

Vite proxies the frontend's `/api` requests to the local FastAPI service. Open <http://localhost:5173> and check the engine status in the application. You can also open the API documentation at <http://127.0.0.1:8000/docs>.

### 7. Confirm that the trained model is ready

Open this URL in your browser:

<http://127.0.0.1:8000/api/v1/health>

Wait until the response includes:

```json
{
  "status": "ok",
  "engine": "astroverity",
  "model_loaded": true,
  "device": "cpu"
}
```

The `device` value may be `cuda` if you configured GPU inference. If `model_loaded` is `false` or the endpoint reports an error, check the backend terminal for the model-loading exception before trying to process an image.

## Using the application

| Section | Purpose |
|---|---|
| **Home** | Introduction to the image-restoration workflow. |
| **Studio** | Upload supported FITS frames, select single-frame or stack processing, configure processing options, and inspect the result. |
| **Trust Lab** | Explore verification results generated by the training workflow. |
| **Learn** | Understand the image-processing stages and related concepts. |
| **Plates** | Reopen results saved in the current browser. |
| **Settings** | Configure the interface, language, display, and inference engine. |

### Input requirements

The trained backend is designed for raw Bayer-mosaic FITS data from the camera and calibration profile used during training. The current backend validates the FITS header, Bayer pattern, image dimensions, and stack consistency. The repository documentation describes the expected ASI533MC Pro profile and 3008 × 3008 calibration dimensions; use the exact camera/profile configuration associated with your trained model.

- Supported extensions: `.fit`, `.fits`, `.fts`.
- PNG, JPG, and ordinary phone photographs are not valid inputs for the trained raw-image model.
- Stack frames must have matching dimensions and compatible Bayer metadata.
- Single-frame mode processes the first selected frame. Stack mode processes the selected compatible frames together.

The browser Preview engine supports a broader set of display images for interface exploration, but Preview output is not output from the trained model.

### Optional: load measured Trust Lab reports

If your training run generated the report files, copy them into `frontend/public/data/`:

| Model project file | Frontend destination |
|---|---|
| `reports/summary.json` | `frontend/public/data/summary.json` |
| `reports/metrics.json` | `frontend/public/data/metrics.json` |
| `reports/equivalent_frames.json` | `frontend/public/data/equivalent_frames.json` |
| `calib/calibration_report.json` | `frontend/public/data/calibration_report.json` |

These files are optional for starting the application. The Trust Lab remains in its waiting state until measured reports are provided.

## API

The backend exposes its REST API under `/api/v1`.

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/v1/health` | Backend and model readiness. |
| `POST` | `/api/v1/jobs` | Submit FITS files for processing. |
| `GET` | `/api/v1/jobs/{job_id}` | Retrieve job status and processing progress. |
| `DELETE` | `/api/v1/jobs/{job_id}` | Cancel/delete a job. |
| `GET` | `/api/v1/files/{job_id}/{name}` | Retrieve generated result files. |
| `GET` | `/api/v1/metrics` | Retrieve available training verification reports. |
| `GET` | `/metrics/prom` | Prometheus metrics. |

Interactive API documentation is available at <http://127.0.0.1:8000/docs> while the backend is running. For request fields, response structure, limits, and backend configuration, see [`astroverity-api/README.md`](astroverity-api/README.md).

## Development and tests

### Frontend

```bash
cd frontend
npm ci
npm test
npm run build
```

### Backend

```bash
cd astroverity-api
python -m venv .venv
# Activate the virtual environment, then:
pip install -r requirements-dev.txt
pytest
```

The backend test suite can run without the trained model for its contract and service tests. Tests that exercise actual model inference require the model assets and an appropriate PyTorch installation.

## Troubleshooting

| Problem | What to check |
|---|---|
| `ASTROVERITY_PROJECT` error | Confirm the variable points to the model project root, not directly to `src/` or `src/astroverity/`. |
| `No module named astroverity` | Confirm `PYTHONPATH` includes `<model-project>/src` and that `<model-project>/src/astroverity/` exists. |
| Library progress-hook error | Apply the compatibility patch from `astroverity-api/library_patch/astroverity/` to the trained library. |
| `model_loaded: false` | Read the backend terminal output. Check model/export files, calibration assets, PyTorch installation, and device configuration. |
| Frontend stays in Preview mode | Confirm the backend is running, `/api/v1/health` responds, and `frontend/.env.local` contains the three settings shown above. Restart Vite after changing environment variables. |
| FITS file rejected | Check that the file is raw Bayer FITS from the supported camera profile and that its dimensions and Bayer header match the calibration. |
| CUDA is unavailable | Verify the NVIDIA driver and install a compatible CUDA-enabled PyTorch build, or switch to `ASTROVERITY_DEVICE=cpu`. |
| Port already in use | Stop the process using port `5173` or `8000`, or change the relevant development-server port. |

## Notes

- The training notebook is included as the model-training and verification workflow. This setup assumes your model is already trained and does not ask you to train it again.
- The model project directory is separate from this repository and may contain large weights and calibration assets; do not commit those files unless you intentionally want to version them.
- The API currently uses local SQLite storage and local result files for job management.
- The Preview engine is intended for exploring the interface and browser-side processing, not as a substitute for trained-model inference.
