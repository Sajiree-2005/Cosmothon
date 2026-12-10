"""Ingest one target: register -> stack -> reference-in-frame-geometry -> training patch cache (local disk)."""
from __future__ import annotations
import os, time, gc
import numpy as np
from scipy import ndimage as ndi
from . import calib as C_, register as rg, stack as st, io_utils as io
from .noise import gat


def quality_score(fwhm, med_fwhm, nstars, med_nstars, trail_px):
    q = 1.0
    if np.isfinite(fwhm) and np.isfinite(med_fwhm):
        q *= float(np.clip(med_fwhm / max(fwhm, 1e-3), 0, 1)) ** 2
    q *= float(np.clip(nstars / max(med_nstars, 1), 0, 1)) ** 0.5
    return q


def pick_patch_centres(master, N, P, K, rng, margin):
    """Mixture of star-rich, extended-structure and random sky patches inside the always-valid area."""
    C, h, w = master.shape
    lum = master.mean(0)
    valid = N.min(0) >= 0.9 * N.max()
    valid = ndi.binary_erosion(valid, iterations=margin)
    ok = np.zeros_like(valid); ok[P // 2:h - P // 2, P // 2:w - P // 2] = True
    valid &= ok
    ys, xs = np.nonzero(valid)
    if len(ys) == 0:
        raise RuntimeError("no valid area for patches")
    sm = ndi.gaussian_filter(lum, 12)
    hp = lum - ndi.gaussian_filter(lum, 2)
    star_s = np.abs(ndi.maximum_filter(hp, 9) * valid)
    ext_s = np.abs(ndi.gaussian_filter(sm - ndi.gaussian_filter(sm, 40), 4)) * valid
    cent = []
    for kind, n in (("star", int(K * 0.4)), ("ext", int(K * 0.3)), ("rand", K - int(K * 0.4) - int(K * 0.3))):
        if kind == "rand":
            idx = rng.choice(len(ys), n, replace=False)
            cent += [(ys[i], xs[i]) for i in idx]
        else:
            sc = (star_s if kind == "star" else ext_s)[valid]
            p = np.maximum(sc, 0) ** 2; p = p / p.sum() if p.sum() > 0 else None
            idx = rng.choice(len(ys), n, replace=False, p=p)
            cent += [(ys[i], xs[i]) for i in idx]
    return np.array(cent, int)


def ingest_target(name, files, cal, cal_flags, pattern, cfg, out_dir, cache_dir, log=io.log, is_holdout=False):
    """Heavy lifting for one target. Writes small products to Drive (out_dir) and the patch cache to local disk."""
    t0 = time.time()
    os.makedirs(out_dir, exist_ok=True); os.makedirs(cache_dir, exist_ok=True)

    # Memory protection: Cap processed frames for large targets (like M33 with 121 frames) to prevent OOM
    max_frames = cfg.max_frames_per_target if cfg.max_frames_per_target > 0 else 40
    if len(files) > max_frames:
        log(f"[{name}] too many frames ({len(files)}). Subsampling to {max_frames} to protect memory.")
        idx = np.unique(np.linspace(0, len(files) - 1, max_frames).round().astype(int))
        files = [files[i] for i in idx]

    Q = []
    for f in files:
        raw, _ = io.read_light(f)
        Q.append(C_.calibrate_mosaic(raw, cal, pattern, cal_flags["use_dark"], cal_flags["use_flat"]))
    F = len(Q)
    log(f"[{name}] calibrated {F} frames in {time.time() - t0:.0f}s")

    Ms, X, V, info, ref = rg.register_all(Q)
    for i, f in enumerate(files):
        info[i]["file"] = os.path.basename(f)
    log(f"[{name}] registered ({sum(i["method"]=='stars' for i in info)}/{F} by stars) {time.time() - t0:.0f}s")

    R = st.build_stack(X, V, Q, Ms, cfg)
    fw = np.array([i["fwhm_quad"] for i in info]); ns = np.array([i["nstars"] for i in info])
    medf, medn = np.nanmedian(fw), np.median(ns)
    for f in range(F):
        info[f]["trail_px"] = int(R["trails"][f].sum())
        info[f]["quality"] = quality_score(fw[f], medf, ns[f], medn, info[f]["trail_px"])
        info[f]["g"] = R["g"][f].tolist(); info[f]["o"] = R["o"][f].tolist()
        info[f]["M"] = np.asarray(Ms[f]).tolist()

    # ---- Drive products (small) -----------------------------------------------------------------------
    master = R["S"] / np.maximum(R["N"], 1)
    io.atomic_savez(os.path.join(out_dir, "stack.npz"), S=R["S"], N=R["N"].astype(np.uint8), a=R["a"], b=R["b"], zmed=R["zmed"])
    io.atomic_savez_c(os.path.join(out_dir, "masks.npz"),
                      rej=np.stack([io.pack_bool(r) for r in R["rej"]]), trails=np.stack([io.pack_bool(t) for t in R["trails"]]),
                      shape=np.array(R["S"].shape))
    meta = dict(target=name, n_frames=F, ref_index=ref, a=R["a"], b=R["b"], median_fwhm_quad=medf, frames=info,
                n_trail_frames=int(sum(i["trail_px"] > 0 for i in info)), pattern=pattern, files=[os.path.basename(f) for f in files],
                seconds=time.time() - t0)
    io.save_json(os.path.join(out_dir, "meta.json"), meta)

    # ---- patch cache ----------------------------------------------------------------------------------
    build_patch_cache(Q, X, V, Ms, R, info, master, cfg, cache_dir, name, log)

    # Explicit memory cleanup
    del X, V, Q, R
    gc.collect()
    return meta


def build_patch_cache(Q, X, V, Ms, R, info, master, cfg, cache_dir, name, log=io.log, nframes=None):
    P, K = cfg.patch, cfg.patches_per_target
    import zlib
    rng = np.random.default_rng(zlib.crc32(name.encode()))
    F = len(Q)
    qual = np.array([i["quality"] for i in info])
    order = np.argsort(-qual)
    fsel = np.sort(order[: min(F, nframes or 32)])
    fsel = [f for f in fsel if qual[f] >= 0.35] or list(order[:8])
    cent = pick_patch_centres(master, R["N"], P, K, rng, margin=12)
    xs, ts, ws, tms, zm, fid = [], [], [], [], [], []
    h, w = master.shape[1:]
    for f in fsel:
        M = np.asarray(Ms[f], np.float64)
        T, wt = st.reference_in_frame(R, f, Q[f], M)
        Minv = cv2_invert(M)
        tm_f = rg.warp_back(R["trails"][f].astype(np.float32), M, nearest=True) > 0.5
        for (cy, cx) in cent:
            px, py = Minv @ np.array([cx, cy, 1.0])
            y0 = int(round(py)) - P // 2; x0 = int(round(px)) - P // 2
            if y0 < 0 or x0 < 0 or y0 + P > h or x0 + P > w:
                continue
            sl = (slice(None), slice(y0, y0 + P), slice(x0, x0 + P))
            wpatch = wt[y0:y0 + P, x0:x0 + P]
            if wpatch.mean() < 0.98:
                continue
            xs.append(Q[f][sl]); ts.append(T[sl]); ws.append(wpatch.astype(np.uint8))
            tms.append(tm_f[y0:y0 + P, x0:x0 + P].astype(np.uint8)); zm.append(R["zmed"][f]); fid.append(f)
    if not xs:
        log(f"[{name}] WARNING: empty patch cache"); return 0
    np.save(os.path.join(cache_dir, f"{name}_x.npy"), np.stack(xs).astype(np.float16))
    np.save(os.path.join(cache_dir, f"{name}_t.npy"), np.stack(ts).astype(np.float16))
    np.save(os.path.join(cache_dir, f"{name}_w.npy"), np.stack(ws))
    np.save(os.path.join(cache_dir, f"{name}_tm.npy"), np.stack(tms))
    np.savez(os.path.join(cache_dir, f"{name}_aux.npz"), a=R["a"], b=R["b"], zmed=np.stack(zm), fid=np.array(fid))
    log(f"[{name}] patch cache: {len(xs)} patches from {len(fsel)} frames")
    return len(xs)


def cv2_invert(M):
    import cv2
    return cv2.invertAffineTransform(np.asarray(M, np.float64))
