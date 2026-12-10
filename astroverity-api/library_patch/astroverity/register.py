"""Star-based sub-pixel registration working on CFA quad-planes (no demosaic interpolation)."""
from __future__ import annotations
import numpy as np
import cv2
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from skimage.feature import peak_local_max
from skimage.registration import phase_cross_correlation
from .calib import mad_sigma


def luminance(q):
    return q.sum(0) / q.shape[0]


def detect_stars(q, max_stars=400, nsig=6.0):
    L = luminance(q).astype(np.float32)
    bg = ndi.gaussian_filter(L, 20)
    for _ in range(2):
        s = mad_sigma((L - bg)[::3, ::3])
        bg = ndi.gaussian_filter(np.where(L - bg < 3 * s, L, bg), 20)
    D = ndi.gaussian_filter(L - bg, 1.2)
    sg = mad_sigma(D[::3, ::3])
    pk = peak_local_max(D, min_distance=5, threshold_abs=nsig * sg, num_peaks=max_stars, exclude_border=12)
    if len(pk) == 0:
        return np.zeros((0, 3), np.float32), D, sg
    # centroid refinement (5x5 centre of mass)
    out = []
    for r, c in pk:
        w = np.clip(D[r - 2:r + 3, c - 2:c + 3], 0, None)
        s = w.sum()
        if s <= 0: continue
        yy, xx = np.mgrid[-2:3, -2:3]
        out.append((c + (w * xx).sum() / s, r + (w * yy).sum() / s, D[r, c]))
    return np.array(out, np.float32), D, sg


def star_quality(q, stars, n=60, half=7):
    """Median HFR-based FWHM (quad-plane px) and star count. FWHM ~ 2*HFR for a Gaussian."""
    L = luminance(q)
    h, w = L.shape
    hfr = []
    order = np.argsort(-stars[:, 2])[: n * 2] if len(stars) else []
    yy, xx = np.mgrid[-half:half + 1, -half:half + 1]
    rr = np.hypot(yy, xx).ravel()
    srt = np.argsort(rr)
    for i in order:
        cx, cy = int(round(stars[i, 0])), int(round(stars[i, 1]))
        if cx < half or cy < half or cx >= w - half or cy >= h - half: continue
        win = L[cy - half:cy + half + 1, cx - half:cx + half + 1]
        ring = np.concatenate([win[0], win[-1], win[:, 0], win[:, -1]])
        v = np.clip(win - np.median(ring), 0, None).ravel()
        if v.sum() <= 0 or win.max() > 0.9: continue
        cum = np.cumsum(v[srt]) / v.sum()
        k = np.searchsorted(cum, 0.5)
        hfr.append(rr[srt][min(k, len(rr) - 1)])
        if len(hfr) >= n: break
    return (2.0 * float(np.median(hfr)) if hfr else float("nan")), int(len(stars))


def _enh(D, sg):
    return np.log1p(np.clip(D / sg, 0, 200)).astype(np.float32)


def estimate_transform(ref_stars, ref_enh, stars, enh, shape):
    """Return (2x3 affine mapping frame->reference, n_inliers, method)."""
    try:
        shift, _, _ = phase_cross_correlation(ref_enh, enh, upsample_factor=4, normalization=None)
    except Exception:
        shift = np.array([0.0, 0.0])
    dy, dx = float(shift[0]), float(shift[1])
    M0 = np.array([[1, 0, dx], [0, 1, dy]], np.float64)
    if len(stars) < 6 or len(ref_stars) < 6:
        return M0, 0, "phase"
    tree = cKDTree(ref_stars[:, :2])
    src = stars[:, :2].astype(np.float64)
    M = M0
    for tol in (4.0, 1.5, 1.0):
        pred = src @ M[:, :2].T + M[:, 2]
        d, j = tree.query(pred, distance_upper_bound=tol)
        ok = np.isfinite(d)
        if ok.sum() < 8:
            return M0, int(ok.sum()), "phase"
        A, inl = cv2.estimateAffinePartial2D(src[ok], ref_stars[j[ok], :2].astype(np.float64),
                                             method=cv2.RANSAC, ransacReprojThreshold=0.7, maxIters=2000)
        if A is None:
            return M0, int(ok.sum()), "phase"
        M = A
    scale = float(np.hypot(M[0, 0], M[1, 0]))
    if not (0.99 < scale < 1.01):
        return M0, 0, "phase"
    return M, int(inl.sum()), "stars"


def warp_planes(q, M, shape=None):
    h, w = q.shape[1:]
    out = np.empty_like(q)
    for i in range(q.shape[0]):
        out[i] = cv2.warpAffine(q[i], M, (w, h), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    ones = cv2.warpAffine(np.ones((h, w), np.float32), M, (w, h), flags=cv2.INTER_LINEAR,
                          borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    valid = ndi.binary_erosion(ones > 0.999, iterations=3)
    return out, valid


def warp_back(img, M, nearest=False):
    """Map an image from REFERENCE geometry back into a frame's own geometry (M maps frame -> reference)."""
    h, w = img.shape[-2:]
    fl = (cv2.INTER_NEAREST if nearest else cv2.INTER_LANCZOS4) | cv2.WARP_INVERSE_MAP
    if img.ndim == 2:
        return cv2.warpAffine(img, M, (w, h), flags=fl, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    return np.stack([cv2.warpAffine(img[i], M, (w, h), flags=fl, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
                     for i in range(img.shape[0])])


def valid_in_frame(shape, M):
    ones = warp_back(np.ones(shape, np.float32), M)
    return ndi.binary_erosion(ones > 0.999, iterations=3)


def register_all(Q, log=None, progress=None):
    """Detect stars in every calibrated frame, pick the richest as reference, estimate transforms and resample.
    Returns (Ms, X, V, info). X are resampled copies (for stacking); Q stays untouched for training/inference."""
    from .io_utils import report
    n = len(Q)
    stars = []
    for i, q in enumerate(Q):
        stars.append(detect_stars(q)); report(progress, "align", 0.5 * (i + 1) / n)
    ref = int(np.argmax([len(s[0]) for s in stars]))
    ref_enh = _enh(stars[ref][1], stars[ref][2])
    Ms, X, V, info = [], [], [], []
    for i, q in enumerate(Q):
        M, n_in, meth = estimate_transform(stars[ref][0], ref_enh, stars[i][0], _enh(stars[i][1], stars[i][2]), q.shape[1:])
        w_, v_ = warp_planes(q, M)
        Ms.append(M); X.append(w_); V.append(v_)
        fw, ns = star_quality(q, stars[i][0])
        info.append(dict(inliers=n_in, method=meth, fwhm_quad=fw, nstars=ns))
        report(progress, "align", 0.5 + 0.5 * (i + 1) / n)
    return Ms, np.stack(X), np.stack(V), info, ref
