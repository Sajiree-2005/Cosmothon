"""Synthetic ASI533-like data (CFA mosaic, uint16 FITS) used for self-tests and smoke tests only."""
from __future__ import annotations
import os
import numpy as np
from .io_utils import merge_quad, write_fits

E_PER_ADU = 0.318


def _render(shape, stars, nebs, shift):
    h, w = shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    img = np.zeros(shape, np.float32)
    for (x, y, f, s) in stars:
        x0, y0 = x + shift[0], y + shift[1]
        xi, yi = int(x0), int(y0)
        r = int(4 * s + 2)
        ys, ye, xs, xe = max(yi - r, 0), min(yi + r + 1, h), max(xi - r, 0), min(xi + r + 1, w)
        if ys >= ye or xs >= xe: continue
        g = np.exp(-((xx[ys:ye, xs:xe] - x0) ** 2 + (yy[ys:ye, xs:xe] - y0) ** 2) / (2 * s * s))
        img[ys:ye, xs:xe] += f * g / (2 * np.pi * s * s)
    for (x, y, amp, s) in nebs:
        img += amp * np.exp(-((xx - x - shift[0]) ** 2 + (yy - y - shift[1]) ** 2) / (2 * s * s))
    return img


def make_calibration(h2, pattern="RGGB", seed=0):
    rng = np.random.default_rng(seed)
    H = 2 * h2
    bias = 0.0425 + rng.normal(0, 5e-5, (H, H)).astype(np.float32)
    hot = rng.random((H, H)) < 2e-4
    dark_true = np.full((H, H), 7e-5, np.float32)
    dark_true[hot] += rng.uniform(0.01, 0.3, hot.sum()).astype(np.float32)
    dark = bias + dark_true + rng.normal(0, 3e-5, (H, H)).astype(np.float32)
    yy, xx = np.mgrid[0:H, 0:H].astype(np.float32)
    vig = 1 - 0.12 * (((xx - H / 2) ** 2 + (yy - H / 2) ** 2) / (H / 2) ** 2)
    dust = np.ones((H, H), np.float32)
    for _ in range(6):
        cx, cy, r = rng.uniform(0, H), rng.uniform(0, H), rng.uniform(8, 20)
        dust *= 1 - 0.05 * np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * r * r))
    flatsig = 0.45 * vig * dust
    flat = bias + flatsig
    return bias, dark, flat.astype(np.float32), (bias, dark_true, vig * dust)


def make_target(path, n_frames, h2, calib_truth, seed, pattern="RGGB", trails=(3,), sky=0.012, drift=0.7):
    rng = np.random.default_rng(seed)
    os.makedirs(path, exist_ok=True)
    bias_t, dark_t, flatmap = calib_truth
    nst = 70
    stars = [(rng.uniform(15, h2 - 15), rng.uniform(15, h2 - 15), 10 ** rng.uniform(-1.0, 1.3) * 0.5, rng.uniform(1.4, 1.8)) for _ in range(nst)]
    nebs = [(rng.uniform(50, h2 - 50), rng.uniform(50, h2 - 50), rng.uniform(0.002, 0.006), rng.uniform(15, 35)) for _ in range(3)]
    colour = np.array([0.8, 1.0, 1.0, 0.7], np.float32)
    shift = np.zeros(2)
    truths = []
    for i in range(n_frames):
        shift = shift + rng.normal(0, drift, 2) + np.array([0.3, 0.1])
        base = _render((h2, h2), stars, nebs, shift)
        yy, xx = np.mgrid[0:2 * h2, 0:2 * h2].astype(np.float32)
        grad = sky * (1 + 0.5 * (xx / (2 * h2)) + 0.3 * (yy / (2 * h2)))
        q_signal = np.stack([base * c for c in colour])
        mos_sig = merge_quad(q_signal, pattern)
        sky_m = grad
        if i in trails:
            tr = np.zeros((h2, h2), np.float32)
            x0, y0 = rng.uniform(0, h2 * 0.3), rng.uniform(0, h2)
            ang = rng.uniform(-0.5, 0.5)
            for t in np.linspace(0, h2 * 1.2, int(h2 * 2.5)):
                xx_, yy_ = int(x0 + t * np.cos(ang)), int(y0 + t * np.sin(ang))
                if 0 <= xx_ < h2 and 0 <= yy_ < h2:
                    tr[yy_, xx_] += 0.02
            from scipy.ndimage import gaussian_filter
            tr = gaussian_filter(tr, 1.2) * 4
            mos_sig = mos_sig + merge_quad(np.stack([tr] * 4), pattern)
        tru = (mos_sig + sky_m) * flatmap
        e = rng.poisson(np.clip(tru, 0, None) * 65535 * E_PER_ADU).astype(np.float32)
        adu = e / E_PER_ADU / 65535 + rng.normal(0, 1.5 / E_PER_ADU / 65535, tru.shape).astype(np.float32)
        adu = adu + bias_t + dark_t
        arr = np.clip(adu * 65535, 0, 65535).astype(np.uint16)
        write_fits(os.path.join(path, f"2026-06-23_03-{i:02d}-00__-10.00_60.00s_{i:04d}.fits"), arr)
        truths.append(shift.copy())
    return truths
