# Test results

Run: `pytest` (Python 3.12, one CPU core, no GPU, no PyTorch, stand-in network). 64 passed, 6 warnings in 36.96s

| Area | Tests | What they prove |
|---|---|---|
| Contract (`test_contract.py`) | health, single flow, options/skipped stages, 10-frame stack, progress monotonic, delete, `/metrics`, `/metrics/prom` | response shapes, stage ids/statuses, URLs resolve, files are valid PNGs |
| Failure paths (`test_errors.py`) | bad mode/options/counts, PNG/JPG 415, hidden image bytes, not-FITS, truncated, garbage header, wrong size, RGB cube, wrong/missing Bayer pattern, stack size mismatch, MP/file/request/memory caps (413), traversal, sanitised engine error, 500 without trace | clean `{"detail"}` errors, no crash, no path leak |
| Security (`test_security.py`) | API key, rate limit 429, CORS allow-list, wildcard refused in production, trusted proxy handling, headers, filename never used on disk | |
| Job engine (`test_jobs.py`) | bounded queue 503 + Retry-After, cancel running/queued, restart => failed:interrupted, TTL cleanup (no leaked files, orphans removed), inputs deleted, memory budget, graceful shutdown, 20 concurrent submissions | queue depth never above cap, memory budget never exceeded, no 500s |
| Updated-spec checks (`test_contract.py`, `test_security.py`) | trails skipped in stack mode when the option is off, `/health` stays `ok` while loading, 2 GB upload default, `AV_CORS` alias, restart message `interrupted by restart` | |
| Real library code (`test_library_integration.py`) | golden single frame (API == direct `denoise_frame`, <=1 grey level), 12-frame stack, blind noise, progress hooks at every stage, abort from callback, RGB rejection | the patched library and engine adapter work end to end; the four PNGs have identical size equal to `width` x `height` |

## Not covered (needs the real model files)

* Golden test against the **trained** network, ONNX-vs-PyTorch parity (`scripts/check_onnx_parity.py`), GPU path.
* Load test with real 3008x3008 frames and measured memory (`docs/PERFORMANCE.md`).
* The Studio in a real browser against the live backend (`VITE_API_MODE=live`). What was run instead: the frontend's own `LiveApi` client against the running service (`frontend/tests/live.integration.test.ts`, 5 passed: health, single frame, 10-frame stack, PNG rejection message, cancel), the frontend unit tests (20 passed), the production build, and browser e2e sections 1-2 on a software rasteriser (31 passed). Sections 3-5 (GPU passes) and the Step 5 real-data run need your GPU browser and real frames.
