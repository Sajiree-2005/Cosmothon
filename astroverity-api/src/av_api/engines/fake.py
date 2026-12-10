"""Development/test engine. NOT the AstroVerity model: a numpy smoothing filter with the same I/O behaviour.

Only enabled with AV_ENV=development AV_ENGINE=fake, and it labels itself in /health and in every report.
"""

from __future__ import annotations

import time

import numpy as np
from astropy.io import fits
from PIL import Image
from scipy import ndimage as ndi

from ..config import Settings
from .base import Progress, RunRequest, RunResult
from .report import STABLE, build_report


def _planes(mosaic: np.ndarray) -> np.ndarray:  # RGGB only; this engine is for plumbing tests
    return np.stack([mosaic[0::2, 0::2], mosaic[0::2, 1::2], mosaic[1::2, 0::2], mosaic[1::2, 1::2]]).astype(np.float32)


def _rgb(q: np.ndarray) -> np.ndarray:
    rgb = np.stack([q[0], 0.5 * (q[1] + q[2]), q[3]], -1)
    lo, hi = np.percentile(rgb, [1, 99.7])
    y = np.clip((rgb - lo) / max(hi - lo, 1e-9), 0, 1)
    return (np.arcsinh(20 * y) / np.arcsinh(20) * 255).astype(np.uint8)


class FakeEngine:
    name = "astroverity-fake"

    def __init__(self, settings: Settings, expected_shape: tuple[int, int] | None = None):
        self.s = settings
        self.ready = False
        self.load_error: str | None = None
        self.device = "cpu"
        self.expected_shape = expected_shape
        self.pattern: str | None = "RGGB"
        self.calibration_flags = {"use_dark": False, "use_flat": False}
        self.onnx_active = False
        self.fail_next = False  # test hook

    def load(self) -> None:
        self.ready = True

    def _tick(self, progress: Progress, stage: str, f: float) -> None:
        progress(stage, f)
        if self.s.fake_delay_seconds:
            time.sleep(self.s.fake_delay_seconds)

    def run(self, req: RunRequest, progress: Progress) -> RunResult:
        if self.fail_next:
            self.fail_next = False
            raise RuntimeError("boom at /secret/place/model.pt")
        t0 = time.time()
        out = req.out_dir
        out.mkdir(parents=True, exist_ok=True)
        files = req.files if req.mode == "stack" else req.files[:1]
        frames = []
        for i, f in enumerate(files):
            frames.append(_planes(np.asarray(fits.getdata(f), np.float32)))
            self._tick(progress, "calibrate", (i + 1) / len(files))
        if req.mode == "stack":
            self._tick(progress, "align", 1.0)
        q = np.mean(frames, 0)
        self._tick(progress, "noise", 1.0)
        n_tiles = 4
        for k in range(n_tiles):
            self._tick(progress, "denoise", (k + 1) / n_tiles)
        x = np.stack([ndi.gaussian_filter(p, 1.0) for p in q])
        if req.remove_trails:
            self._tick(progress, "trails", 1.0)
        if req.flatten_background:
            self._tick(progress, "background", 1.0)
        self._tick(progress, "verify", 0.5)
        Image.fromarray(_rgb(q)).save(out / STABLE["before"])
        Image.fromarray(_rgb(x)).save(out / STABLE["after"])
        prov = np.ones(x.shape[1:], np.uint8)
        pal = np.array([[40, 160, 60], [70, 110, 190], [220, 60, 60], [240, 190, 40]], np.uint8)
        Image.fromarray(pal[prov]).save(out / STABLE["provenance"])
        Image.fromarray((np.zeros(x.shape[1:]) * 255).astype(np.uint8)).save(out / STABLE["uncertainty"])
        names = {
            "before": STABLE["before"],
            "after": STABLE["after"],
            "provenance": STABLE["provenance"],
            "uncertainty": STABLE["uncertainty"],
        }
        if req.flatten_background:
            Image.fromarray(_rgb(ndi.gaussian_filter(q, (0, 40, 40)))).save(out / STABLE["background"])
            names["background"] = STABLE["background"]
        mosaic = np.zeros((x.shape[1] * 2, x.shape[2] * 2), np.float32)
        for i, (r, c) in enumerate(((0, 0), (0, 1), (1, 0), (1, 1))):
            mosaic[r::2, c::2] = x[i]
        fits.PrimaryHDU(mosaic).writeto(out / STABLE["fits"], overwrite=True)
        names["fits"] = STABLE["fits"]
        progress("verify", 1.0)
        notes = ["Test engine: a smoothing filter, NOT the AstroVerity model."]
        if req.mode != "stack" and len(req.files) > 1:
            notes.append(f"Single-frame mode: only the first of {len(req.files)} files was processed.")
        rep = build_report(
            {"seconds": time.time() - t0, "a": [1e-4] * 4, "b": [1e-9] * 4, "trail_pixels": 0},
            mode=req.mode,
            n_frames=len(files),
            display_name=req.display_names[0],
            notes=notes,
        )
        return RunResult(width=x.shape[2], height=x.shape[1], engine=self.name, report=rep, files=names)

    def gpu_memory_bytes(self) -> int | None:
        return None
