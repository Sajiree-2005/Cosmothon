"""Shared post-processing: turn a library report into the API report, and give outputs their stable names."""

from __future__ import annotations

import math
import shutil
from pathlib import Path
from typing import Any

STABLE = {
    "before": "before.png",
    "after": "after.png",
    "provenance": "provenance.png",
    "uncertainty": "uncertainty.png",
    "background": "background.png",
    "fits": "cleaned.fits",
}


def _num(v: Any) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _vec(v: Any) -> list[float]:
    try:
        return [float(x) for x in v]
    except TypeError:
        return []


def stabilise_outputs(out_dir: Path, stem: str, with_background: bool) -> dict[str, str]:
    """Rename <stem>_<kind>.* to the stable names and return the kind -> name map for files that exist."""
    src = {
        "before": f"{stem}_before.png",
        "after": f"{stem}_after.png",
        "provenance": f"{stem}_provenance.png",
        "uncertainty": f"{stem}_uncertainty.png",
        "fits": f"{stem}_clean_cfa.fits",
    }
    if with_background:
        src["background"] = f"{stem}_background.png"
    found: dict[str, str] = {}
    for kind, name in src.items():
        p = out_dir / name
        if p.is_file():
            shutil.move(str(p), str(out_dir / STABLE[kind]))
            found[kind] = STABLE[kind]
    for leftover in out_dir.glob(f"{stem}_*"):
        leftover.unlink(missing_ok=True)
    return found


def build_report(
    raw: dict, *, mode: str, n_frames: int, display_name: str | None, notes: list[str], trails_removed_frames: int | None = None
) -> dict:
    """Only fields the library actually measured are included. Provenance 'measured' is not computed by the library,
    so it is reported as 0 and the remainder as denoised (documented in the notes)."""
    inp = _num(raw.get("pixels_inpainted_pct")) or 0.0
    unc = _num(raw.get("pixels_uncertain_pct")) or 0.0
    rep: dict[str, Any] = {
        "mode": "stack" if mode == "stack" else "single_frame",
        "frames": n_frames,
        "pixels_measured_pct": 0.0,
        "pixels_denoised_pct": round(max(0.0, 100.0 - inp - unc), 3),
        "pixels_inpainted_pct": round(inp, 3),
        "pixels_uncertain_pct": round(unc, 3),
        "a": _vec(raw.get("a", [])),
        "b": _vec(raw.get("b", [])),
        "notes": notes,
    }
    if display_name and mode != "stack":
        rep["file"] = display_name
    for key in ("seconds", "median_uncertainty_sigma", "reject_fraction_pct"):
        v = _num(raw.get(key))
        if v is not None:
            rep[key] = round(v, 4)
    if (tp := _num(raw.get("trail_pixels"))) is not None:
        rep["trail_pixels"] = int(tp)
    ftr = raw.get("frames_with_trails_removed", trails_removed_frames)
    if ftr is not None:
        rep["frames_with_trails_removed"] = int(ftr)
    return rep
