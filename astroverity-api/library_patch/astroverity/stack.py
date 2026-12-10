"""Multi-frame statistics: photometric normalisation, noise model, outlier/trail rejection, leave-one-out reference.

The leave-one-out (LOO) stack of the OTHER frames is an independent, low-noise estimate of the true sky
for every frame. It is the training target (Noise2Stack) and the independent reference used by the guard."""
from __future__ import annotations
import numpy as np
from scipy import ndimage as ndi
from .calib import mad_sigma
from .noise import fit_noise_from_pairs, gat


def robust_median(X, V, chunk=128):
    """Per-pixel median over frames. X (F,C,h,w), V (F,h,w) bool -> (C,h,w)."""
    F, C, h, w = X.shape
    out = np.empty((C, h, w), np.float32)
    try:
        import torch
        dev = "cuda" if torch.cuda.is_available() else "cpu"
        for r0 in range(0, h, chunk):
            t = torch.from_numpy(np.ascontiguousarray(X[:, :, r0:r0 + chunk])).to(dev)
            v = torch.from_numpy(np.ascontiguousarray(V[:, None, r0:r0 + chunk])).to(dev).expand_as(t)
            t = torch.where(v, t, torch.full_like(t, float("nan")))
            m = torch.nanmedian(t, dim=0).values
            out[:, r0:r0 + chunk] = torch.nan_to_num(m, nan=0.0).cpu().numpy()
    except ImportError:
        for r0 in range(0, h, chunk):
            t = np.where(V[:, None, r0:r0 + chunk], X[:, :, r0:r0 + chunk], np.nan)
            out[:, r0:r0 + chunk] = np.nan_to_num(np.nanmedian(t, axis=0))
    return out


def fit_photometry(X, V, ref, nsamp=250_000, seed=0):
    """Per-frame, per-channel linear map x_f ~ g*ref + o (transparency + sky offset)."""
    F, C = X.shape[:2]
    Vall = V.all(0)
    ys, xs = np.nonzero(Vall)
    rng = np.random.default_rng(seed)
    sel = rng.choice(len(ys), min(nsamp, len(ys)), replace=False)
    ys, xs = ys[sel], xs[sel]
    g = np.ones((F, C), np.float32); o = np.zeros((F, C), np.float32)
    for c in range(C):
        r = ref[c][ys, xs].astype(np.float64)
        for f in range(F):
            x = X[f, c][ys, xs].astype(np.float64)
            keep = np.ones_like(r, bool)
            for _ in range(4):
                A = np.stack([r[keep], np.ones(keep.sum())], 1)
                sol, *_ = np.linalg.lstsq(A, x[keep], rcond=None)
                res = x - (sol[0] * r + sol[1])
                s = mad_sigma(res[keep])
                keep = np.abs(res) < 3 * s
            g[f, c], o[f, c] = sol
    return g, o


def fit_noise_model(Q, Ms, ref0, g, o, nframes=16, nsamp=150_000, seed=1):
    """(a,b) per channel from UNRESAMPLED frames vs the reference mapped back into each frame's geometry.
    (Resampled frames would under-estimate noise: interpolation smooths and correlates it.)"""
    from .register import warp_back, valid_in_frame
    F, C = len(Q), Q[0].shape[0]
    rng = np.random.default_rng(seed)
    fr = np.unique(np.linspace(0, F - 1, min(nframes, F)).round().astype(int))
    neff = 1.0 + np.pi / (2.0 * F)
    Ls = [[] for _ in range(C)]; Ds = [[] for _ in range(C)]
    for f in fr:
        back = warp_back(ref0, Ms[f]); ok = valid_in_frame(ref0.shape[1:], Ms[f])
        ys, xs = np.nonzero(ok)
        sel = rng.choice(len(ys), min(nsamp, len(ys)), replace=False)
        for c in range(C):
            lv = g[f, c] * back[c][ys[sel], xs[sel]] + o[f, c]
            Ls[c].append(lv); Ds[c].append(Q[f][c][ys[sel], xs[sel]] - lv)
    a = np.zeros(C, np.float32); b = np.zeros(C, np.float32)
    for c in range(C):
        a[c], b[c] = fit_noise_from_pairs(np.concatenate(Ls[c]), np.concatenate(Ds[c]), neff)
    return a, b


def detect_trails(d_c, min_len=50, nsig=4.0):
    """d_c: combined standardised residual (h,w). Returns bool mask of elongated bright streaks (satellites/planes)."""
    s = ndi.gaussian_filter(d_c, 1.0)
    thr = nsig * mad_sigma(s[::2, ::2])
    lab, n = ndi.label(s > thr, structure=np.ones((3, 3)))
    if n == 0:
        return np.zeros(d_c.shape, bool)
    objs = ndi.find_objects(lab)
    keep = np.zeros(n + 1, bool)
    for i, sl in enumerate(objs, start=1):
        hh, ww = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
        if max(hh, ww) < min_len * 0.7:
            continue
        ys, xs = np.nonzero(lab[sl] == i)
        if len(ys) < min_len * 0.7:
            continue
        cov = np.cov(np.stack([xs, ys]))
        ev = np.sort(np.linalg.eigvalsh(cov))
        major, minor = 4 * np.sqrt(max(ev[1], 1e-9)), 4 * np.sqrt(max(ev[0], 1e-9))
        if major >= min_len and minor / major < 0.15:
            keep[i] = True
    m = keep[lab]
    return ndi.binary_dilation(m, iterations=3) if m.any() else m


def build_stack(X, V, Q, Ms, cfg, progress=None):
    """X (F,C,h,w) frames resampled to the reference grid, V (F,h,w) validity, Q the same frames UNRESAMPLED,
    Ms their frame->reference affines. Returns everything needed downstream."""
    from .io_utils import report
    F, C, h, w = X.shape
    report(progress, "noise", 0.0)
    ref0 = robust_median(X, V); report(progress, "noise", 0.4)
    g, o = fit_photometry(X, V, ref0); report(progress, "noise", 0.7)
    a, b = fit_noise_model(Q, Ms, ref0, g, o); report(progress, "noise", 1.0)
    report(progress, "trails", 0.0)
    S = np.zeros((C, h, w), np.float32); N = np.zeros((C, h, w), np.float32)
    rej, trails = [], []
    for f in range(F):
        lvl = g[f][:, None, None] * ref0 + o[f][:, None, None]
        pos_l = np.maximum(lvl, 0)
        sig = np.sqrt(a[:, None, None] * pos_l + b[:, None, None] + (cfg.flux_tolerance * pos_l) ** 2)
        d = (X[f] - lvl) / sig
        vv = V[f]
        # resampling smooths noise by a frame-dependent amount: calibrate the threshold scale per frame/channel
        sc = np.array([mad_sigma(d[c][vv][::5]) for c in range(C)], np.float32)[:, None, None]
        d = d / np.maximum(sc, 0.3)
        comb = np.where(vv, d.sum(0) / np.sqrt(C), 0.0)
        tm = detect_trails(comb, cfg.trail_min_len)
        m = vv[None] & (d < cfg.reject_k_pos) & (d > -cfg.reject_k_neg) & (~tm)[None]
        xn = (X[f] - o[f][:, None, None]) / g[f][:, None, None]
        S += np.where(m, xn, 0.0).astype(np.float32); N += m
        rej.append(m); trails.append(tm)
        report(progress, "trails", (f + 1) / F)
    zmed = np.zeros((F, C), np.float32)
    for f in range(F):
        z = gat(Q[f][:, ::4, ::4], a, b)
        zmed[f] = np.median(z.reshape(C, -1), 1)
    return dict(S=S, N=N, g=g, o=o, a=a, b=b, rej=rej, trails=trails, zmed=zmed, ref0=ref0)


def reference_in_frame(R, f, X_f, M, min_n=3):
    """Independent low-noise reference for frame f, expressed in the frame's OWN geometry and units.
    Returns (target (C,h,w), weight (h,w) bool)."""
    from .register import warp_back, valid_in_frame
    g, o = R["g"][f][:, None, None], R["o"][f][:, None, None]
    xn = (X_f - o) / g
    l, ne = loo(R["S"], R["N"], xn, R["rej"][f])
    tgt = warp_back(l * g + o, M)
    nev = warp_back(ne.min(0).astype(np.float32), M)
    wt = (nev >= min_n - 0.5) & valid_in_frame(l.shape[1:], M)
    return tgt.astype(np.float32), wt


def loo(S, N, xn, m):
    """Leave-one-out mean of the other frames (normalised units). xn: frame (normalised), m: its accepted mask."""
    mf = m.astype(np.float32)
    return (S - mf * xn) / np.maximum(N - mf, 1.0), N - mf
