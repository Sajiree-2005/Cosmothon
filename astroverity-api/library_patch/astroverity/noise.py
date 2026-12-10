"""Poisson-Gaussian noise model + Generalised Anscombe Transform (variance stabilisation)."""
from __future__ import annotations
import numpy as np
from scipy import ndimage as ndi, optimize


def _ab(v):
    v = np.asarray(v, np.float32)
    return v.reshape(-1, 1, 1) if v.ndim == 1 else v


def gat(x, a, b):
    """x: (C,H,W) linear; a,b: (C,) with var = a*x + b. Output has ~unit noise variance."""
    a, b = _ab(a), _ab(b)
    arg = np.maximum(a * x + 0.375 * a * a + b, 1e-12)
    return (2.0 / a) * np.sqrt(arg)


def gat_inv(z, a, b):
    a, b = _ab(a), _ab(b)
    return a * z * z / 4.0 - 0.375 * a - b / a


def fit_ab(level, resid_var, weights=None):
    """Fit var = a*level + b (a,b >= 0) by weighted NNLS."""
    A = np.stack([level, np.ones_like(level)], 1)
    w = np.ones(len(level)) if weights is None else np.sqrt(weights)
    # scale columns so NNLS is well-conditioned
    sc = np.array([max(level.max(), 1e-9), 1.0])
    sol, _ = optimize.nnls((A / sc) * w[:, None], resid_var * w)
    a, b = sol[0] / sc[0], sol[1]
    return float(max(a, 1e-9)), float(max(b, 1e-12))


def fit_noise_from_pairs(levels, diffs, neff_factor=1.0, nbins=40):
    """levels, diffs: 1-D arrays of samples (signal level, frame - reference). Robust binned fit."""
    lo, hi = np.percentile(levels, [1, 97])
    edges = np.linspace(lo, hi, nbins + 1)
    idx = np.clip(np.digitize(levels, edges) - 1, 0, nbins - 1)
    L, V, W = [], [], []
    for k in range(nbins):
        sel = idx == k
        n = int(sel.sum())
        if n < 200:
            continue
        d = diffs[sel]
        s = 1.4826 * np.median(np.abs(d - np.median(d)))
        L.append(np.median(levels[sel])); V.append(s * s / neff_factor); W.append(n)
    if len(L) < 4:
        s = 1.4826 * np.median(np.abs(diffs - np.median(diffs)))
        return 1e-6, float(s * s / neff_factor)
    return fit_ab(np.array(L), np.array(V), np.array(W, float))


def estimate_noise_single(q, nbins=24):
    """Blind per-channel (a,b) from ONE frame (C,H,W) using a high-pass residual. Used when no camera profile exists."""
    out = []
    for c in range(q.shape[0]):
        x = q[c]
        sm = ndi.uniform_filter(x, 3)
        res = (x - sm) * np.sqrt(9.0 / 8.0)         # var(res) = var(x) for iid noise
        lvl = ndi.uniform_filter(x, 7)[2:-2, 2:-2].ravel(); r = res[2:-2, 2:-2].ravel()
        sub = np.random.default_rng(0).choice(len(lvl), min(len(lvl), 1_500_000), replace=False)
        a, b = fit_noise_from_pairs(lvl[sub], r[sub], 1.0, nbins)
        out.append((a, b))
    return np.array([o[0] for o in out], np.float32), np.array([o[1] for o in out], np.float32)
