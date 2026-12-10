"""Hallucination guard + metric suite. Everything is measured against an INDEPENDENT multi-frame reference."""
from __future__ import annotations
import numpy as np
from scipy import ndimage as ndi
from skimage.metrics import structural_similarity
from skimage.feature import peak_local_max
from .calib import mad_sigma
from .noise import gat


def stretch(img, lo=None, hi=None, beta=40.0):
    lo = np.percentile(img, 1) if lo is None else lo
    hi = np.percentile(img, 99.7) if hi is None else hi
    y = np.clip((img - lo) / max(hi - lo, 1e-12), 0, None)
    return np.arcsinh(beta * y) / np.arcsinh(beta)


def psnr_ssim(test, ref, lo, hi):
    a, b = stretch(test, lo, hi), stretch(ref, lo, hi)
    mse = np.mean((a - b) ** 2)
    return float(10 * np.log10(1.0 / max(mse, 1e-12))), float(structural_similarity(a, b, data_range=1.0))


def star_catalog(ref_lum, n=150, nsig=8, border=16):
    sm = ndi.gaussian_filter(ref_lum, 1.2)
    bgd = ndi.gaussian_filter(ref_lum, 20)
    s = mad_sigma((sm - bgd)[::3, ::3])
    pk = peak_local_max(sm - bgd, min_distance=8, threshold_abs=nsig * s, num_peaks=n, exclude_border=border)
    return pk


def aperture_flux(img, pk, r=4.0, r_in=6.0, r_out=9.0):
    yy, xx = np.mgrid[-10:11, -10:11]; rr = np.hypot(yy, xx)
    ap = rr <= r; an = (rr >= r_in) & (rr <= r_out)
    h, w = img.shape
    out = np.full(len(pk), np.nan)
    for i, (y, x) in enumerate(pk):
        if y < 10 or x < 10 or y >= h - 10 or x >= w - 10: continue
        win = img[y - 10:y + 11, x - 10:x + 11]
        out[i] = (win[ap] - np.median(win[an])).sum()
    return out


def photometry_report(x_in, x_out, x_ref, pk, r=4.0):
    f_in, f_out, f_ref = (aperture_flux(a, pk, r) for a in (x_in, x_out, x_ref))
    ok = np.isfinite(f_in) & np.isfinite(f_out) & np.isfinite(f_ref) & (f_ref > 0)
    f_in, f_out, f_ref = f_in[ok], f_out[ok], f_ref[ok]
    def stat(f):
        ratio = f / f_ref
        slope = float(np.polyfit(f_ref, f, 1)[0])
        return dict(median_ratio=float(np.median(ratio)), scatter_pct=float(100 * 1.4826 * np.median(np.abs(ratio - np.median(ratio)))), slope=slope)
    return dict(n_stars=int(ok.sum()), raw=stat(f_in), denoised=stat(f_out))


def hfr(img, pk, half=8, n=40):
    yy, xx = np.mgrid[-half:half + 1, -half:half + 1]; rr = np.hypot(yy, xx).ravel(); srt = np.argsort(rr)
    out = []
    for y, x in pk:
        if y < half or x < half or y >= img.shape[0] - half or x >= img.shape[1] - half: continue
        win = img[y - half:y + half + 1, x - half:x + half + 1]
        ring = np.concatenate([win[0], win[-1], win[:, 0], win[:, -1]])
        v = np.clip(win - np.median(ring), 0, None).ravel()
        if v.sum() <= 0: continue
        cum = np.cumsum(v[srt]) / v.sum()
        # sub-pixel interpolation of the half-flux radius
        k = np.searchsorted(cum, 0.5)
        r0 = rr[srt][max(k - 1, 0)]; r1 = rr[srt][min(k, len(rr) - 1)]
        c0 = cum[max(k - 1, 0)]; c1 = cum[min(k, len(cum) - 1)]
        out.append(r0 + (0.5 - c0) / max(c1 - c0, 1e-9) * (r1 - r0))
        if len(out) >= n: break
    return float(np.median(out)) if out else float("nan")


def hallucination_index(z_out, z_ref, sigma_z, neff, star_mask, k=4.0):
    """Per-pixel standardised disagreement between the model output and an independent reference (stabilised domain).
    excess = structure the model added that the reference does not support; erased = real structure removed."""
    sd = np.sqrt(sigma_z ** 2 + 1.0 / np.maximum(neff, 1))
    e = (z_out - z_ref) / sd
    e = ndi.uniform_filter(e, size=(1, 3, 3)) * 3.0   # 3x3 matched filter (noise std preserved)
    sky = ~star_mask
    return dict(excess_pct_sky=float(100 * (e[:, sky] > k).mean()), erased_pct_sky=float(100 * (e[:, sky] < -k).mean()),
                excess_pct_stars=float(100 * (e[:, star_mask] > k).mean()), erased_pct_stars=float(100 * (e[:, star_mask] < -k).mean()),
                map=e)


def detect_sources(img_z, nsig=5.0, smooth=1.5):
    """Count compact sources in a (stabilised) noise-like image (mean over planes)."""
    u = img_z.mean(0)
    s = ndi.gaussian_filter(u, smooth)
    sg = mad_sigma(s[::2, ::2])
    pk = peak_local_max(s - np.median(s), min_distance=3, threshold_abs=nsig * sg)
    return len(pk), float(sg)
