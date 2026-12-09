# AstroVerity — Web App (frontend)

Immersive, accessible web app for **verifiable AI cleanup of night-sky photos**: phone shots, DSLR pictures, astro-camera frames and FITS files.
Part 3 of the project (ML model on Colab → backend → **frontend**). It works on its own in **demo mode** (everything runs in the browser) and switches to the **live AI engine** automatically when the backend is reachable.

**Stack:** React 19 · TypeScript · Vite 8 · Tailwind CSS 4 · three.js + React Three Fiber · Motion · Zustand · IndexedDB (`idb-keyval`) · Vitest. Reference API: Python · FastAPI.

---

## 1. What you get

| Page | What it does |
|---|---|
| **Home** (`/`) | Full-screen 3D sky. Move across it: the left side shows raw sensor noise, the right side is cleaned. Scroll flies the camera through the nebula. Three-step intro, trust features, live before/after slider. |
| **Studio** (`/studio`) | Drag-drop / paste / pick FITS, PNG, JPG, WebP (up to 60 files). Single frame or stack. Options for trails, glow, blind noise. Animated 8-stage pipeline with plain-language narration while the 3D sky "cleans itself" with a wave of light. |
| **Results** (`/results/:id`) | Before/after slider with wheel/pinch zoom, pan, keyboard control, hold-to-compare, fullscreen. Tabs: Compare · **Trust map** (measured / cleaned / repaired / uncertain) · Uncertainty · Removed glow. Trust report cards. Downloads: cleaned **FITS**, PNG, original, JSON report. |
| **Trust Lab** (`/verify`) | The seven verification tests explained for beginners, with charts that fill from **your measured results** (see §6). Never shows a number that was not measured. |
| **Learn** (`/learn`) | Interactive "stack the frames, watch the noise melt" demo, concept cards at three levels (young explorer / curious hobbyist / expert), glossary, FAQ, phone-photo tips. |
| **My Sky** (`/library`) | Everything you cleaned, saved on-device (IndexedDB) with thumbnails. |
| **Settings** (`/settings`) | Night/Daylight theme, text size (3 steps), animation level, 3D quality, English/हिन्दी, explanation level, engine mode and backend address with a connection test, erase-all. |
| **About** (`/about`) | Pipeline diagram, privacy, honest limits, credits. |

Built for every age and ability: skip link, keyboard-operable everywhere, ARIA roles on custom controls, visible focus, reduced-motion support (system setting or manual "Calm" mode), large-text mode, high contrast tokens, touch-first gestures, safe-area insets for phones, responsive from 320 px phones to ultra-wide displays. The 3D sky has automatic quality tiers, pauses in background tabs, falls back to a static CSS sky when WebGL is missing, and is disabled in the light theme.

---

## 2. Prerequisites

* **Node.js 20.19+ or 22.12+** (check: `node -v`) and npm 10+.
* A modern browser (Chrome/Edge/Firefox/Safari from 2023 onward, any phone).
* Optional: **Python 3.10+** (reference API), **Docker 24+** (container deployment).

---

## 3. Run it (step by step)

```bash
# 1. unzip and enter the folder
unzip astroverity-frontend.zip && cd astroverity-frontend

# 2. install dependencies (uses the committed package-lock.json)
npm ci

# 3. start the dev server
npm run dev
```

Open **http://localhost:5173**. With no backend running the app says **"Demo engine"** in the top bar and everything works in the browser.
Try it right away: **Home → "Try a sample sky"** (generates a noisy synthetic FITS frame with a satellite trail), or drop your own photos in the Studio.

Other commands:

```bash
npm run typecheck   # TypeScript, strict
npm test            # 28 unit/integration tests (Vitest)
npm run build       # type-check + production build into dist/
npm run preview     # serve dist/ on http://localhost:4173
```

### Demo engine vs live engine

| | Demo engine | Live engine |
|---|---|---|
| Where it runs | In your browser (Web Worker) | Your backend (`/api/v1`) |
| What it does | Edge-preserving filter, sigma-clipped stacking, glow flattening, heuristic trust maps, FITS export | The trained AstroVerity model: verified calibration, registration, Noise2Stack AI denoising, trails, background, calibrated uncertainty |
| Privacy | Photos never leave the browser | Photos go only to the backend address in Settings |
| Limits | No satellite-trail removal, no frame alignment, images capped at 1500 px | Full resolution |

The mode is chosen by `VITE_API_MODE` (`auto` default · `demo` · `live`) and can be overridden in **Settings → Engine connection**. In `auto`, the app calls `GET /api/v1/health` at start-up; if it answers the chip turns green ("Live AI engine"), otherwise it falls back to the demo engine.

---

## 4. Connect a backend

### 4a. The included reference API (FastAPI) — 2 minutes

```bash
cd reference_api
python -m venv .venv && source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --port 8000
```

In another terminal run `npm run dev` in the project root. The Vite dev server proxies `/api` to `http://127.0.0.1:8000` (change with `VITE_DEV_BACKEND`). The top bar now shows **Live AI engine**.
Out of the box the reference API uses a **stub engine** (a Pillow filter) so you can develop and demo the full network path. Its notes say so explicitly in every report.

### 4b. Serve the real trained model

The Colab notebook writes an importable library and the exported model to `Cosmothon/AstroVerity/` on Drive. Copy that folder to the machine that runs the API (a GPU is optional; CPU works for single frames), then:

```bash
pip install torch numpy scipy scikit-image opencv-python-headless astropy onnxruntime   # inference dependencies
export ASTROVERITY_PROJECT=/path/to/Cosmothon/AstroVerity
export PYTHONPATH=$ASTROVERITY_PROJECT/src
cd reference_api && uvicorn main:app --port 8000
```

`GET /api/v1/health` now reports `"model_loaded": true`. Nothing in the frontend changes: the same contract is served with real results. (When you build your own production backend, keep the contract in §7 and swap `reference_api` out.)

---

## 5. Show real results on the Home page

Copy a before/after pair produced by the notebook (`Cosmothon/AstroVerity/outputs/demo/*_before.png` and `*_after.png`) to:

```
public/showcase/before.png
public/showcase/after.png
```

The Home slider then says "Real AstroVerity result". Without them it shows an in-browser demo on a generated sky, clearly labelled.

## 6. Fill the Trust Lab with your measured results

After the notebook finishes, copy these files from `Cosmothon/AstroVerity/` into `public/data/` (or load them in the page with **Load result files**):

| File in Drive | Copy to |
|---|---|
| `reports/summary.json` | `public/data/summary.json` |
| `reports/metrics.json` | `public/data/metrics.json` |
| `reports/equivalent_frames.json` | `public/data/equivalent_frames.json` |
| `calib/calibration_report.json` | `public/data/calibration_report.json` |

The page auto-detects each file by its content, draws the PSNR comparison, injection–recovery curves, hallucination indicators, photometry, honesty of error bars, trail/glow tests, equivalent exposure and the calibration audit. **No numbers ship with the app**: until you add files, every test shows "Waiting for your measured results".

---

## 7. API contract (`/api/v1`)

| Method & path | Body → response |
|---|---|
| `GET /health` | → `{"status":"ok","version":"1.0.0","engine":"astroverity","model_loaded":true,"device":"cuda"}` |
| `POST /jobs` | multipart: `files` (1..60), `mode` = `single` \| `stack`, `options` = JSON `{"remove_trails":true,"flatten_background":true,"blind_noise":false}` → **202** `{"job_id":"…"}` |
| `GET /jobs/{id}` | → job object (below). The app polls every 0.7 s. |
| `DELETE /jobs/{id}` | cancel / delete → 204 |
| `GET /files/{id}/{name}` | result files (PNG, FITS) |

```jsonc
{
  "job_id": "…", "status": "queued|running|done|failed", "stage": "denoise", "progress": 0.55, "error": null,
  "stages": [{"id":"upload","status":"done"}, {"id":"calibrate","status":"running"}, …],   // ids: upload calibrate align noise denoise trails background verify; status: pending running done skipped
  "result": {                                   // present when status = done
    "width": 1504, "height": 1504, "engine": "astroverity",
    "before_url": "/api/v1/files/…/before.png", "after_url": "…", "provenance_url": "…", "uncertainty_url": "…",
    "background_url": null, "fits_url": "…/cleaned.fits",
    "report": { "mode":"stack", "frames":12, "seconds":41.2, "frames_with_trails_removed":2, "trail_pixels":0, "reject_fraction_pct":1.3,
                "pixels_measured_pct":0, "pixels_denoised_pct":97.1, "pixels_inpainted_pct":0.4, "pixels_uncertain_pct":2.5,
                "median_uncertainty_sigma":0.31, "a":[…], "b":[…], "notes":["…"] }
  }
}
```

Errors use FastAPI's `{"detail": "message"}`; the app shows the message to the user. `provenance_url` is a PNG colour-coded green = measured, blue = cleaned, red = repaired, yellow = uncertain.

---

## 8. Deploy

### Static hosting (Netlify, Vercel, Cloudflare Pages, S3 + CDN)
`npm run build` → upload `dist/`. SPA fallback is configured by `public/_redirects` (Netlify/Cloudflare); on other hosts rewrite all unknown paths to `/index.html`. Point the app to your API with `VITE_API_BASE=https://api.example.com/api/v1` at build time, or let users set it in Settings. Allow the web origin in the API's CORS (`AV_CORS`).

### Docker (web + API behind nginx)
```bash
docker compose up --build        # web on http://localhost:8080, /api proxied to the API container
```
`nginx.conf` already adds gzip, immutable caching for hashed assets, a strict Content-Security-Policy, 600 MB uploads and SPA fallback. To serve the real model, extend `reference_api/Dockerfile` with the inference dependencies from §4b and uncomment the `ASTROVERITY_PROJECT` lines in `docker-compose.yml`.

### Reference API settings (environment)
`AV_DATA_DIR` (default `./data`) · `AV_MAX_FILES` (60) · `AV_MAX_UPLOAD_MB` (500) · `AV_JOB_TTL_SECONDS` (86400) · `AV_WORKERS` (1) · `AV_CORS` (`*`; set your origin in production) · `ASTROVERITY_PROJECT` · `ASTROVERITY_DEVICE`.

---

## 9. Project structure

```
src/
  main.tsx, App.tsx          entry, routes (lazy-loaded pages), settings → <html> attributes
  app/        settings.ts (persisted prefs), jobs.ts (run + poll + save)
  api/        types.ts (contract) · live.ts (fetch client) · mock.ts (in-browser engine behind same interface)
              engine.ts (auto/demo/live selection) · library.ts (IndexedDB)
  engine/     fits.ts / fitsWriter.ts (FITS read/write) · demoCore.ts (kernels) · demo.worker.ts · png.ts · sample.ts
  three/      SkyCanvas.tsx + shaders.ts (nebula/grain backdrop + 3-7k stars) · SkyBackground.tsx (fallbacks) · sceneState.ts
  components/ BeforeAfter, Dropzone, StageTimeline, TrustCards, Charts, TiltCard, Navbar …
  pages/      Home, Studio, Results, Verify, Learn, Library, Settings, About, NotFound
  i18n/       en.ts (source of truth) · hi.ts (Hindi, falls back to English per key)
  content/    plain-language texts at three levels
reference_api/  FastAPI server + engines (stub / real AstroVerity)
tests/          engine, API mapping, worker end-to-end, page/component tests
```

**Add a language:** create `src/i18n/xx.ts` (partial dictionary), register it in `src/i18n/index.ts` and the `lang` type in `app/settings.ts`.
**Change the look:** colour tokens live in `src/index.css` (`:root` / `[data-theme=light]`).
**Tune the 3D sky:** star counts in `SkyCanvas.tsx` (`COUNTS`), shaders in `shaders.ts`.

---

## 10. Troubleshooting

| Symptom | Fix |
|---|---|
| Chip says **Engine offline** | Settings → Engine = *Live* but the API is not reachable. Start the API or set the engine to *Automatic*. Check the address and CORS. |
| `npm ci` fails on old Node | Upgrade to Node 20.19+/22.12+. |
| Blank sky / no 3D | WebGL is blocked or the device is very old. The static sky is used automatically. Try Settings → 3D quality → Light. |
| Large FITS looks dark | Demo engine auto-stretches linear data. In live mode the stretch is done by the backend. |
| Trust Lab empty | See §6 — it only shows measured results. |
| TIFF will not open in demo mode | Browsers cannot decode TIFF. Use the live engine or convert to PNG/FITS. |
| Uploads rejected with 413 | Increase `AV_MAX_UPLOAD_MB` and nginx `client_max_body_size`. |

## 11. Honest limits
The demo engine is a preview, not the AI model; it says so in the UI and in every report. Repaired trail pixels in live mode are inferred and flagged. Background removal cannot separate ultra-large-scale real emission from a gradient. All verification numbers come from the training notebook run you supply.
