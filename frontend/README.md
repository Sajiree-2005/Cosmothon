# AstroVerity — web app

Verifiable AI cleanup for night-sky photos. A cinematic landing page, a pro-style **GPU light table** (the Studio), a **Trust Lab** that only ever shows measured results, an interactive field guide, an on-device archive, and a full settings page — built to work for kids, hobbyists and researchers, on phones, tablets and desktops.

**Stack (all current majors):** React 19 · TypeScript 7 · Vite 8 · React Router 8 · Motion 15 · Zustand 5 · hand-written modern CSS (cascade layers, `oklch()`, `color-mix()`, scroll-driven animations, View Transitions, Popover API, `<dialog>`, `@property`) · **custom WebGL2** renderer and GPU image-processing passes (no 3D library, ~100 kB initial JS) · IndexedDB · Vitest · Puppeteer end-to-end suite · FastAPI reference backend.

---

## 1. Quick start

```bash
# Node 20.19+ or 22.12+ required  (node -v)
npm ci
npm run dev          # http://localhost:5173
```

That is all: with no backend the app runs in **Preview mode** (everything on your GPU, nothing uploaded). Open **Studio → "Stack · 8 frames"** to watch the whole pipeline on a built-in synthetic sky, or drop in your own FITS / PNG / JPG files.

| Command | What it does |
|---|---|
| `npm run dev` | dev server with hot reload |
| `npm run build` | type-check + production build into `dist/` |
| `npm run preview` | serve `dist/` on :4173 |
| `npm test` | 20 unit tests (FITS, noise model, alignment, stacking, stretch, glow model, API mapping, components) |
| `npm run e2e` | **browser end-to-end suite** (needs a built `dist/`; see §6) |

---

## 2. What is in the app

| Route | Experience |
|---|---|
| `/` **Home** | A full-screen **WebGL2 night sky** rendered procedurally in a single shader. Move across it: inside the reticle **lens** the sensor noise is cleaned, outside it is raw. Scrolling walks through five chapters — *Noise → Calibrate (hot pixels flagged and repaired) → Stack (frames converge) → Clean (AI wave) → Prove (trust markers, satellite trail swept away)*. Falls back to a static sky without WebGL2; paper theme turns it into a printed star atlas. |
| `/studio` **Studio** | Three-pane light table: **filmstrip** · **GPU viewer** · **inspector**. Pan/zoom to 80×, pixel grid, live probe HUD (before / after / class / uncertainty), draggable before-after split, Trust-map and Uncertainty views, live **strength slider** and display stretch. Pipeline tab narrates the eight stages at three reading levels. |
| `/studio/:id` | Re-opens a saved plate in the same viewer. |
| `/lab` **Trust Lab** | Seven hallucination tests explained, with charts that fill **only from your measured files** (see §5). |
| `/learn` **Learn** | Two interactive demos (stack frames → noise melts; variance stabilisation), concept cards at three levels, glossary, FAQ, phone-photo tips. |
| `/plates` **Plates** | On-device archive with thumbnails, view-transition into the Studio, optimistic delete. |
| `/settings` | Night / Paper theme, text size ×3, motion, 3D quality, English / हिन्दी, explanation level, reticle cursor, engine mode + backend address with connection test, erase-all. |

Also: **⌘K / Ctrl+K command palette** (works in any language), skip link, full keyboard operation, ARIA roles on every custom control, reduced-motion respect, large-text mode, touch gestures (pinch, drag, tap-to-probe), safe-area insets, PWA manifest.

### The Preview engine (honest description)
It is **not** the trained AI model. It is a real, physics-based pipeline running on your GPU in WebGL2:
`FITS/PNG load → Poisson-Gaussian noise fit → [stack mode: alignment + signal-dependent sigma-clipping, which also rejects satellite trails] → Generalised-Anscombe variance stabilisation → non-local-means denoise → exact inverse transform → robust glow model → trust classification`.
Measured on the built-in sample against ground truth, default settings cut flat-sky noise **≈2.4×** and lower star error (the e2e suite asserts ≥2×). Single-frame trails are *not* removed in Preview mode (stacks reject them); the AI backend handles both. Every report says which engine produced it.

---

## 3. Connect the AI backend

The app speaks the contract below. The production implementation is **[`../astroverity-api`](../astroverity-api)** (run it with the trained model, see the repository README). `reference_api/` is a small stub kept for UI development only.

```bash
cd reference_api
python -m venv .venv && source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --port 8000
```

In the project root create `.env.local`:
```
VITE_API_MODE=auto
VITE_DEV_BACKEND=http://127.0.0.1:8000
```
Restart `npm run dev`. The top-right chip turns green (**AI engine online**). (You can also switch engines at runtime in **Settings → Engine**.)

Out of the box the reference API runs a *stub* filter so the network path can be developed. To serve the trained model from the Colab notebook:
```bash
pip install torch numpy scipy scikit-image opencv-python-headless astropy
export ASTROVERITY_PROJECT=/path/to/AstroVerity
export PYTHONPATH=$ASTROVERITY_PROJECT/src
cd reference_api && uvicorn main:app --port 8000
```
`/health` then reports `"model_loaded": true`.

### Contract (`/api/v1`, snake_case JSON)
| | |
|---|---|
| `GET /health` | `{status, version, engine, model_loaded, device}` |
| `POST /jobs` | multipart `files` (1–60), `mode` = `single`\|`stack`, `options` = `{"remove_trails","flatten_background","blind_noise"}` → **202** `{job_id}` |
| `GET /jobs/{id}` | `{job_id, status: queued\|running\|done\|failed, stage, progress, stages:[{id,status}], error, result}` — polled every 0.7 s |
| `DELETE /jobs/{id}` | cancel + delete (204) |
| `GET /files/{id}/{name}` | result PNG / FITS |

`result` = `{width, height, engine, before_url, after_url, provenance_url, uncertainty_url, fits_url, report:{mode, frames, seconds, frames_with_trails_removed, reject_fraction_pct, pixels_measured_pct, pixels_denoised_pct, pixels_inpainted_pct, pixels_uncertain_pct, median_uncertainty_sigma, notes[]}}`. Stage ids: `upload calibrate align noise denoise trails background verify`. Provenance PNG colours: green = measured, blue = cleaned, red = repaired, yellow = uncertain. Errors: `{"detail": "message"}`.

---

## 4. Showcase assets (optional)
Nothing is faked. If you have a real before/after pair from the notebook (`AstroVerity/outputs/demo/*_before.png`, `*_after.png`), open them in the Studio via the API, or save them as plates. The Home page itself is fully procedural.

## 5. Fill the Trust Lab with your measured results
Copy these from `AstroVerity/` into `public/data/` (or press **Load result files** on the page — they are remembered in the browser):

| Notebook file | Copy to |
|---|---|
| `reports/summary.json` | `public/data/summary.json` |
| `reports/metrics.json` | `public/data/metrics.json` |
| `reports/equivalent_frames.json` | `public/data/equivalent_frames.json` |
| `calib/calibration_report.json` | `public/data/calibration_report.json` |

Until then every test shows "Waiting for your measured results". No numbers ship with the app.

---

## 6. Testing
* **Unit (`npm test`)** — pure logic and components in jsdom.
* **Browser end-to-end (`npm run build && npm run e2e`)** — drives real Chromium with WebGL2 (software rasteriser by default, so it runs anywhere, including CI). It checks: every route on desktop **and** phone for console errors and horizontal overflow; the WebGL sky and scroll story; a complete Studio run on the sample sky **with a ground-truth noise assertion**; live strength slider; all three view modes; keyboard zoom; PNG and FITS export round-trip; save → Plates → re-open; the 8-frame stack with trail rejection; theme / text size / language / command palette; the Trust Lab empty state and file loading. Screenshots land in `e2e/out/`.
  * Use your own browser: `CHROME_PATH="/usr/bin/google-chrome" npm run e2e`.
  * On Windows, Chrome or Edge is detected automatically. To select a different browser in PowerShell: `$env:CHROME_PATH="C:\path\to\chrome.exe"; npm run e2e`.
  * Run sections separately (the GPU passes are slow on a software rasteriser): `E2E_ONLY=3 npm run e2e` (sections 1–5).
  * In PowerShell, set a section with `$env:E2E_ONLY="3"; npm run e2e`.
  * Test hook: opening any page with `?e2e` exposes `window.__av`; `?ss=s` makes the built-in samples smaller.

## 7. Deploy
* **Static hosting** (Netlify, Vercel, Cloudflare Pages, S3 + CDN): `npm run build`, upload `dist/` (`public/_redirects` handles the SPA fallback; elsewhere rewrite unknown paths to `/index.html`). Set `VITE_API_MODE=auto` and `VITE_API_BASE=https://api.example.com/api/v1` at build time to use a backend; allow your origin in the API's CORS (`AV_CORS_ORIGINS`, alias `AV_CORS`).
* **Docker** (web + API behind nginx): `docker compose up --build` → http://localhost:8080. `nginx.conf` adds gzip, immutable asset caching, a strict Content-Security-Policy, 2 GB uploads (raw stacks are ~1.4 GB; keep it above the API's `AV_MAX_UPLOAD_MB`) and SPA fallback. To serve the real model use the repository-root `docker-compose.yml`, which builds `astroverity-api` and mounts the trained project folder.
* Production API environment: see `astroverity-api/README.md` (e.g. `AV_MAX_UPLOAD_MB`, `AV_JOB_TTL_SECONDS`, `AV_WORKERS`, `AV_CORS_ORIGINS`, `ASTROVERITY_PROJECT`, `ASTROVERITY_DEVICE`).

## 8. Project layout
```
src/
  gl/        sky.ts (procedural WebGL2 night sky)  studio.ts (GPU passes + viewer: GAT, NLM, inverse, trust, display)
  engine/    cpu.ts (noise fit, align, stack, stretch, glow)  fits.ts / fitsWriter.ts  sample.ts  imageIO.ts
  app/       studio.ts (state machine: preview + live + plates)  settings.ts  nav.ts (View Transitions)
  api/       types.ts  live.ts (backend client)  engine.ts  library.ts (IndexedDB)
  components/ Nav, Palette, StageViewer, Report, Charts, Cursor, Magnetic …
  pages/     Home, Studio, Lab, Learn, Plates, Settings, NotFound
  i18n/      en.ts (source)  hi.ts (falls back to English per key)
  styles/    global.css (tokens, components)  pages.css  studio.css
reference_api/  FastAPI server + engines (stub / real AstroVerity)
e2e/            browser test suite
tests/          unit tests (+ live.integration.test.ts: runs the real LiveApi client against a running backend when AV_LIVE_URL is set)
```
**Add a language:** create `src/i18n/xx.ts`, register it in `src/i18n/index.ts` and `Lang` in `app/settings.ts`. **Restyle:** all colours/type are tokens at the top of `styles/global.css`.

## 9. Browser support & limits
Chrome/Edge/Safari/Firefox from 2023+. The Studio needs **WebGL2 with float-render support** (`EXT_color_buffer_float`) — virtually all current phones and PCs; if absent the Studio explains why and the rest of the app still works. Preview mode caps images at 2400 px on the long side and 60 files. Satellite-trail removal for single frames, verified calibration and calibrated uncertainty come from the AI backend. Background removal cannot separate ultra-large-scale real emission from a gradient.
