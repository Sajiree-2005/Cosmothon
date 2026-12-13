"""Processing engines behind the reference API.

* StubEngine         - Pillow/NumPy preview filter. Lets the frontend be developed and demoed without the AI model.
* AstroVerityEngine  - wraps the trained pipeline written by the Colab notebook (astroverity.pipeline.AstroVerity).
                       Enabled when ASTROVERITY_PROJECT points at  <Drive>/Cosmothon/AstroVerity  and the notebook's
                       `src` folder is importable (PYTHONPATH=<project>/src).
"""
from __future__ import annotations

import json
import os
import shutil
from pathlib import Path
from typing import Callable, Protocol

import numpy as np
from PIL import Image, ImageFilter

Progress = Callable[[str, float], None]


class Engine(Protocol):
    name: str

    def run(self, files: list[Path], mode: str, options: dict, out: Path, progress: Progress) -> dict: ...


def _load(path: Path, max_side: int = 2000) -> Image.Image:
    if path.suffix.lower() in {".fit", ".fits", ".fts"}:
        try:
            from astropy.io import fits
        except ImportError as e:  # pragma: no cover
            raise ValueError("FITS support needs astropy (pip install astropy)") from e
        d = np.asarray(fits.getdata(path), dtype=np.float32)
        if d.ndim == 3:
            d = d[:3].mean(0)
        lo, hi = np.percentile(d, [1, 99.7])
        d = np.arcsinh(40 * np.clip((d - lo) / max(hi - lo, 1e-9), 0, None)) / np.arcsinh(40)
        im = Image.fromarray((np.clip(d, 0, 1) * 255).astype(np.uint8)).convert("RGB")
    else:
        im = Image.open(path).convert("RGB")
    f = max(im.size) / max_side
    return im.resize((int(im.width / f), int(im.height / f)), Image.LANCZOS) if f > 1 else im


class StubEngine:
    name = "stub"

    def run(self, files, mode, options, out: Path, progress: Progress) -> dict:
        out.mkdir(parents=True, exist_ok=True)
        progress("upload", 0.05)
        frames = [np.asarray(_load(f), np.float32) for f in files]
        if len({f.shape for f in frames}) != 1:
            raise ValueError("All photos in a stack must have the same size.")
        progress("calibrate", 0.2)
        before = np.mean(frames, 0) if mode == "stack" else frames[0]
        progress("denoise", 0.55)
        after_im = Image.fromarray(before.astype(np.uint8)).filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
        after = np.asarray(after_im, np.float32)
        progress("verify", 0.9)
        diff = np.abs(after - before).mean(-1)
        lum = after.mean(-1)
        prov = np.ones(diff.shape, np.uint8)
        prov[(diff < 2.0) & (lum > np.percentile(lum, 90))] = 0
        prov[diff > np.percentile(diff, 99)] = 3
        pal = np.array([[52, 211, 120], [90, 130, 230], [235, 70, 80], [250, 190, 40]], np.uint8)
        unc = np.clip(diff / (np.percentile(diff, 99.5) + 1e-6), 0, 1)
        h, w = prov.shape
        Image.fromarray(before.astype(np.uint8)).save(out / "before.png")
        after_im.save(out / "after.png")
        Image.fromarray(pal[prov]).save(out / "provenance.png")
        Image.fromarray((np.stack([unc, unc ** 0.6, 1 - unc], -1) * 255).astype(np.uint8)).save(out / "uncertainty.png")
        pct = lambda k: float(100 * (prov == k).mean())
        report = dict(mode="stack" if mode == "stack" else "single_frame", frames=len(files), seconds=0.0,
                      pixels_measured_pct=pct(0), pixels_denoised_pct=pct(1), pixels_inpainted_pct=pct(2), pixels_uncertain_pct=pct(3),
                      median_uncertainty_sigma=float(np.median(unc)),
                      notes=["Stub engine: a Pillow median filter, NOT the AstroVerity model. Set ASTROVERITY_PROJECT to serve real results."])
        return dict(width=w, height=h, engine="stub", report=report, files=dict(before="before.png", after="after.png", provenance="provenance.png", uncertainty="uncertainty.png"))


class AstroVerityEngine:
    name = "astroverity"

    def __init__(self, project_dir: str, device: str | None = None):
        from astroverity.pipeline import AstroVerity  # provided by <project>/src (written by the training notebook)

        self.av = AstroVerity(project_dir, device)

    def run(self, files, mode, options, out: Path, progress: Progress) -> dict:
        out.mkdir(parents=True, exist_ok=True)
        progress("calibrate", 0.15)
        rb, rt = bool(options.get("flatten_background", True)), bool(options.get("remove_trails", True))
        if mode == "stack" and len(files) > 1:
            progress("align", 0.35)
            r = self.av.process_stack([str(f) for f in files], str(out), remove_background=rb, name="job")
            stem = "job"
        else:
            progress("denoise", 0.5)
            r = self.av.denoise_frame(str(files[0]), str(out), remove_trails=rt, remove_background=rb, blind_noise=bool(options.get("blind_noise", False)))
            stem = files[0].stem
        progress("verify", 0.92)
        rep = json.loads((out / f"{stem}_report.json").read_text())
        inp, unc = float(rep.get("pixels_inpainted_pct", 0)), float(rep.get("pixels_uncertain_pct", 0))
        rep.update(pixels_measured_pct=0.0, pixels_denoised_pct=max(0.0, 100 - inp - unc))
        for kind in ("before", "after", "provenance", "uncertainty"):
            shutil.copy(out / f"{stem}_{kind}.png", out / f"{kind}.png")
        fits_src = out / f"{stem}_clean_cfa.fits"
        if fits_src.exists():
            shutil.copy(fits_src, out / "cleaned.fits")
        h, w = r["clean"].shape[1] * 1, r["clean"].shape[2] * 1
        files_map = dict(before="before.png", after="after.png", provenance="provenance.png", uncertainty="uncertainty.png")
        if (out / "cleaned.fits").exists():
            files_map["fits"] = "cleaned.fits"
        return dict(width=int(w), height=int(h), engine="astroverity", report=rep, files=files_map)


def make_engine() -> Engine:
    proj = os.environ.get("ASTROVERITY_PROJECT")
    if proj:
        return AstroVerityEngine(proj, os.environ.get("ASTROVERITY_DEVICE"))
    return StubEngine()
