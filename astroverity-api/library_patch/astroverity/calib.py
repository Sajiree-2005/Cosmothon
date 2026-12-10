"""Physics-first calibration with a validity audit.

Master bias/dark/flat are checked against the light frames before they are trusted. If a master does not
belong to the same optical train / camera unit (it can make data worse), it is switched off and replaced by
a data-derived substitute."""
from __future__ import annotations
import numpy as np
from scipy import ndimage as ndi
from .io_utils import split_quad, merge_quad, read_fits, to_unit, log

NB8 = [(-2, 0), (2, 0), (0, -2), (0, 2), (-2, -2), (-2, 2), (2, -2), (2, 2)]


def mad_sigma(a):
    a = a[np.isfinite(a)]
    return 1.4826 * np.median(np.abs(a - np.median(a))) + 1e-12


def build_calibration(bias, dark, flat, pattern, hot_sigma=8.0):
    """Return dict(dark, flat_q, defects). `dark` already contains the bias level (Siril master dark)."""
    d = split_quad(dark - bias, pattern)
    defects = np.zeros(dark.shape, bool)
    for i in range(4):
        med = np.median(d[i]); s = mad_sigma(d[i])
        defects_q = d[i] > med + hot_sigma * s
        m = np.zeros(dark.shape, bool)
        from .io_utils import _PATTERN_POS, CH
        r, c = _PATTERN_POS[pattern][CH[i]]
        m[r::2, c::2] = defects_q
        defects |= m
    fq = split_quad(flat - bias, pattern).copy()
    for i in range(4):
        fq[i] /= max(np.median(fq[i]), 1e-6)
    dead = (fq < 0.5) | (fq > 2.0)
    for i in range(4):
        from .io_utils import _PATTERN_POS, CH
        r, c = _PATTERN_POS[pattern][CH[i]]
        defects[r::2, c::2] |= dead[i]
    fq = np.clip(fq, 0.2, 5.0)
    coords = np.argwhere(defects).astype(np.int32)
    strength = (dark - bias)[coords[:, 0], coords[:, 1]] if len(coords) else np.zeros(0)
    top = coords[np.argsort(-strength)[:300]] if len(coords) else coords
    return {"dark": dark.astype(np.float32), "flat_q": fq.astype(np.float32), "defects": coords,
            "hot_top": top.astype(np.int32), "bias": bias.astype(np.float32)}


def repair_defects(mosaic, coords):
    if len(coords) == 0:
        return mosaic
    if mosaic.ndim == 3:
        # Adaptively repair defects channel-by-channel for 3D images
        out = mosaic.copy()
        for i in range(mosaic.shape[0]):
            out[i] = repair_defects(mosaic[i], coords)
        return out
    H, W = mosaic.shape
    r, c = coords[:, 0], coords[:, 1]
    vals = np.stack([mosaic[np.clip(r + dy, 0, H - 1), np.clip(c + dx, 0, W - 1)] for dy, dx in NB8], 1)
    mosaic[r, c] = np.median(vals, 1)
    return mosaic


def calibrate_mosaic(raw, cal, pattern, use_dark=True, use_flat=True, repair=True):
    m = raw - cal["dark"] if use_dark else raw - np.float32(np.median(cal["dark"]))
    if repair:
        m = repair_defects(m, cal["defects"])
    q = split_quad(m, pattern)
    if use_flat:
        q = q / cal["flat_q"]
    return q


def neighbour_residual(mosaic):
    """pixel minus median of its 8 same-colour neighbours (distance 2 on the CFA grid)."""
    p = np.pad(mosaic, 2, mode="reflect")
    H, W = mosaic.shape
    nb = np.stack([p[2 + dy:2 + dy + H, 2 + dx:2 + dx + W] for dy, dx in NB8])
    return mosaic - np.median(nb, 0)


def detect_defects_from_lights(raw_samples, pattern, k=6.0, frac=0.6):
    """Fallback when no trustworthy master dark exists: persistent single-pixel outliers in the lights."""
    cnt = np.zeros(raw_samples[0].shape, np.int16)
    for r in raw_samples:
        res = neighbour_residual(r)
        s = mad_sigma(res[::2, ::2])
        cnt += (np.abs(res) > k * s).astype(np.int16)
    return np.argwhere(cnt >= max(2, int(frac * len(raw_samples)))).astype(np.int32)


def _rough(img, s1=3.0, s2=40.0):
    y = ndi.gaussian_filter(img, s1) - ndi.gaussian_filter(img, s2)
    return mad_sigma(y[20:-20, 20:-20])


def audit_calibration(raw_samples, cal, pattern):
    """raw_samples: list of raw mosaics from several targets/frames. Returns decision dict."""
    out = {"use_dark": True, "use_flat": True, "n_samples": len(raw_samples)}
    if len(raw_samples) < 3:
        out["note"] = "too few samples to audit; masters accepted"
        return out
    # ---- dark: does the master dark's pixel pattern exist in the lights? -----------------------------
    top = cal.get("hot_top", np.zeros((0, 2), np.int32))
    if len(top) >= 10:
        fr = []
        for r in raw_samples[:6]:
            res = neighbour_residual(r)
            s = mad_sigma(res[::2, ::2])
            fr.append(float((res[top[:, 0], top[:, 1]] > 3 * s).mean()))
        out["hot_pixel_match_fraction"] = float(np.mean(fr))
        out["use_dark"] = bool(np.mean(fr) >= 0.30)
    else:
        out["use_dark"] = True
    if not out["use_dark"]:
        out["self_defects"] = int(len(detect_defects_from_lights(raw_samples, pattern)))
    # ---- flat: does it flatten the sky? (median across different targets removes stars) --------------
    qa, qb = [], []
    for r in raw_samples:
        m = r - cal["dark"] if out["use_dark"] else r - np.float32(np.median(cal["dark"]))
        q = split_quad(repair_defects(m.copy(), cal["defects"]), pattern)
        qa.append(q / np.median(q, axis=(1, 2), keepdims=True))
        qb.append(q / cal["flat_q"] / np.median(q / cal["flat_q"], axis=(1, 2), keepdims=True))
    ma, mb = np.median(np.stack(qa), 0), np.median(np.stack(qb), 0)
    ra = np.mean([_rough(ma[i]) for i in range(4)]); rb = np.mean([_rough(mb[i]) for i in range(4)])
    la = np.mean([ndi.gaussian_filter(ma[i][::8, ::8], 8).std() for i in range(4)])
    lb = np.mean([ndi.gaussian_filter(mb[i][::8, ::8], 8).std() for i in range(4)])
    out.update(sky_roughness_no_flat=float(ra), sky_roughness_with_flat=float(rb),
               sky_gradient_no_flat=float(la), sky_gradient_with_flat=float(lb))
    out["use_flat"] = bool(rb < 0.9 * ra or lb < 0.8 * la)
    out["note"] = ("masters verified against the lights" if out["use_dark"] and out["use_flat"] else
                   "a master failed verification and was switched off (self-calibration fallback)")
    return out
