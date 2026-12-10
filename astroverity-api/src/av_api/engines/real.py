"""Engine backed by the trained AstroVerity library (astroverity.pipeline.AstroVerity)."""

from __future__ import annotations

import inspect
import logging
import time
from pathlib import Path
from typing import Any

import numpy as np

from ..config import Settings
from .base import Progress, RunRequest, RunResult
from .report import build_report, stabilise_outputs

log = logging.getLogger("av.engine")


class AstroVerityEngine:
    name = "astroverity"

    def __init__(self, settings: Settings):
        self.s = settings
        self.ready = False
        self.load_error: str | None = None
        self.device = settings.device
        self.expected_shape: tuple[int, int] | None = None
        self.pattern: str | None = None
        self.calibration_flags: dict = {}
        self.onnx_active = False
        self._av: Any = None
        self._onnx_forward = None

    # ------------------------------------------------------------------ loading
    def load(self) -> None:
        try:
            self._load()
        except Exception as exc:  # surfaced via /health; details stay in the server log
            log.exception("model load failed")
            self.load_error = f"model failed to load ({type(exc).__name__})"
            self.ready = False

    def _load(self) -> None:
        from astroverity.pipeline import AstroVerity  # noqa: PLC0415 (heavy import, done once at startup)

        proj = self.s.project_dir
        assert proj is not None
        params = inspect.signature(AstroVerity.denoise_frame).parameters
        if "progress" not in params:
            raise RuntimeError("the astroverity library has no progress hooks; apply library_patch/ first")
        t0 = time.time()
        dev = None if self.s.device == "auto" else self.s.device
        self._av = AstroVerity(str(proj), dev)
        av = self._av
        self.device = str(av.den.device)
        self.pattern = av.pattern
        self.calibration_flags = dict(av.flags)
        dh, dw = av.cal["dark"].shape
        self.expected_shape = (int(dh), int(dw))  # (H, W) of the raw mosaic
        self._warmup()
        if self.s.use_onnx:
            self._enable_onnx(proj)
        self.ready = True
        log.info(
            "model ready", extra={"ctx": {"device": self.device, "seconds": round(time.time() - t0, 2), "onnx": self.onnx_active}}
        )

    def _synthetic_tile(self) -> np.ndarray:
        rng = np.random.default_rng(0)
        a, b = self._av.a.reshape(-1, 1, 1), self._av.b.reshape(-1, 1, 1)
        sig = 0.05 + 0.02 * rng.random((4, 512, 512), dtype=np.float32)
        return (sig + rng.standard_normal(sig.shape).astype(np.float32) * np.sqrt(a * sig + b)).astype(np.float32)

    def _warmup(self) -> None:
        q = self._synthetic_tile()
        self._av.den.denoise_quad(q, self._av.a, self._av.b, None)

    def _enable_onnx(self, proj: Path) -> None:
        """Enable the ONNX CPU path only if it matches PyTorch within tolerance on a tile."""
        from .onnx_path import build_tile_forward, parity_max_abs_diff  # noqa: PLC0415

        if self.device != "cpu":
            log.warning("AV_USE_ONNX ignored: ONNX path is for CPU serving")
            return
        try:
            fwd = build_tile_forward(proj / "export" / "astroverity_512.onnx")
            diff = parity_max_abs_diff(self._av, fwd, self._synthetic_tile())
        except Exception:
            log.exception("ONNX path unavailable; using PyTorch")
            return
        if diff <= self.s.onnx_tolerance:
            self._onnx_forward, self.onnx_active = fwd, True
        log.info(
            "onnx parity", extra={"ctx": {"max_abs_diff": diff, "tolerance": self.s.onnx_tolerance, "enabled": self.onnx_active}}
        )

    # ------------------------------------------------------------------ running
    def run(self, req: RunRequest, progress: Progress) -> RunResult:
        av = self._av
        assert av is not None and self.ready
        out = req.out_dir
        out.mkdir(parents=True, exist_ok=True)
        notes = self._base_notes(req)
        if req.mode == "stack":
            r = av.process_stack(
                [str(p) for p in req.files], str(out), remove_background=req.flatten_background, name="stack", progress=progress
            )
            stem = "stack"
            if not req.remove_trails:
                notes.append("Satellite-trail rejection always runs in stack mode; the option applies to single frames.")
        else:
            kw = {"tile_forward": self._onnx_forward} if self.onnx_active else {}
            r = av.denoise_frame(
                str(req.files[0]),
                str(out),
                remove_trails=req.remove_trails,
                remove_background=req.flatten_background,
                blind_noise=req.blind_noise,
                progress=progress,
                **kw,
            )
            stem = req.files[0].stem
            if req.blind_noise:
                notes.append("Noise model estimated from this frame (blind) instead of the camera profile.")
            if len(req.files) > 1:
                notes.append(f"Single-frame mode: only the first of {len(req.files)} files was processed.")
        clean = r["clean"]  # (4, h, w) CFA planes; PNGs are written at this resolution
        files = stabilise_outputs(out, stem, req.flatten_background)
        report = build_report(
            r["report"],
            mode=req.mode,
            n_frames=len(req.files) if req.mode == "stack" else 1,
            display_name=req.display_names[0],
            notes=notes,
            trails_removed_frames=(1 if r["report"].get("trail_pixels", 0) else 0) if req.mode != "stack" else None,
        )
        return RunResult(width=int(clean.shape[2]), height=int(clean.shape[1]), engine=self.name, report=report, files=files)

    def _base_notes(self, req: RunRequest) -> list[str]:
        notes = [
            "Provenance has no 'measured' class in this version: pixels are classed as denoised, repaired (trail) or uncertain."
        ]
        flags = self.calibration_flags
        if not flags.get("use_dark", True) or not flags.get("use_flat", True):
            off = [n for n, k in (("dark", "use_dark"), ("flat", "use_flat")) if not flags.get(k, True)]
            notes.append(
                f"Master {' and '.join(off)} calibration is switched off in the camera profile "
                "(verification found the masters did not match the lights)."
            )
        return notes

    def gpu_memory_bytes(self) -> int | None:
        try:
            import torch  # noqa: PLC0415

            return int(torch.cuda.memory_allocated()) if torch.cuda.is_available() else None
        except Exception:
            return None
