"""Synthetic FITS frames for tests (raw Bayer mosaics and deliberately broken variants)."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from astropy.io import fits


def star_field(shape=(256, 256), seed=0, shift=(0.0, 0.0), n_stars=70, sky=0.05, noise=True, trail=False) -> np.ndarray:
    """Raw RGGB-like mosaic in 0..1 units: sky gradient + gaussian stars (optionally shifted) + Poisson-Gaussian noise."""
    h, w = shape
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    img = sky + 0.01 * (xx / w) + 0.01 + 0 * yy  # +0.01 stands in for the dark/bias pedestal
    sx, sy = rng.uniform(16, w - 16, n_stars), rng.uniform(16, h - 16, n_stars)
    amp = rng.uniform(0.15, 0.6, n_stars)
    for x0, y0, a in zip(sx + shift[1], sy + shift[0], amp, strict=True):
        x1, x2, y1, y2 = int(x0) - 8, int(x0) + 9, int(y0) - 8, int(y0) + 9
        if x1 < 0 or y1 < 0 or x2 > w or y2 > h:
            continue
        img[y1:y2, x1:x2] += a * np.exp(-((xx[y1:y2, x1:x2] - x0) ** 2 + (yy[y1:y2, x1:x2] - y0) ** 2) / (2 * 1.8**2))
    if trail:
        t = np.arange(0, min(h, w) - 20)
        img[10 + t, 10 + t] += 0.3
    if noise:
        nrng = np.random.default_rng(seed + 1000)
        img = img + nrng.standard_normal(img.shape).astype(np.float32) * np.sqrt(2e-4 * np.clip(img, 0, None) + 1e-9)
    return np.clip(img, 0, 1).astype(np.float32)


def write_fits(
    path: Path,
    mosaic: np.ndarray | None = None,
    *,
    shape=(64, 64),
    bayerpat: str | None = "RGGB",
    bitpix: int = 16,
    extra: dict | None = None,
    seed: int = 0,
) -> Path:
    data = mosaic if mosaic is not None else star_field(shape, seed=seed, n_stars=6)
    arr = (data * 65535).astype(np.uint16) if bitpix == 16 else data.astype(np.float32)
    hdu = fits.PrimaryHDU(arr)
    if bayerpat:
        hdu.header["BAYERPAT"] = bayerpat
    for k, v in (extra or {}).items():
        hdu.header[k] = v
    hdu.writeto(path, overwrite=True)
    return path
