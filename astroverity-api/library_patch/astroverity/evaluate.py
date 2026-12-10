"""End-to-end verification on held-out targets: fidelity vs an independent reference, null test,
injection-recovery, photometry, hallucination index, trail and background tests, equivalent-exposure gain."""
from __future__ import annotations
import os, numpy as np
from scipy import ndimage as ndi
from . import calib as C_, register as rg, stack as st, guard as G, infer as inf, io_utils as io
from .noise import gat, gat_inv
from .calib import mad_sigma


class LazyMasks:
    def __init__(self, path):
        z = np.load(path); self.rej, self.shape = z["rej"], tuple(z["shape"])
    def __len__(self): return len(self.rej)
    def __getitem__(self, i): return io.unpack_bool(self.rej[i], self.shape)


def load_state(out_dir):
    z = np.load(os.path.join(out_dir, "stack.npz")); meta = io.load_json(os.path.join(out_dir, "meta.json"))
    R = dict(S=z["S"], N=z["N"].astype(np.float32), a=z["a"], b=z["b"], zmed=z["zmed"],
             g=np.array([f["g"] for f in meta["frames"]], np.float32), o=np.array([f["o"] for f in meta["frames"]], np.float32),
             rej=LazyMasks(os.path.join(out_dir, "masks.npz")))
    Ms = [np.array(f["M"], np.float64) for f in meta["frames"]]
    return R, Ms, meta


def central_crop(shape, size):
    h, w = shape; s = min(size, h, w)
    y0, x0 = (h - s) // 2, (w - s) // 2
    return slice(y0, y0 + s), slice(x0, x0 + s)


def star_mask_from(ref_q, nsig=3.0, dil=3):
    lum = ref_q.mean(0)
    hp = ndi.gaussian_filter(lum, 1.0) - ndi.gaussian_filter(lum, 12)
    s = mad_sigma(hp[::2, ::2])
    return ndi.binary_dilation(hp > nsig * s, iterations=dil)


def baselines_z(z, which):
    if which == "gauss":
        return ndi.gaussian_filter(z, (0, 1.0, 1.0))
    from skimage.restoration import denoise_nl_means
    return np.stack([denoise_nl_means(p, patch_size=5, patch_distance=6, h=0.8, sigma=1.0, fast_mode=True, channel_axis=None) for p in z]).astype(np.float32)


def evaluate_frame(den, Q_f, T, wt, a, b, neff_mean, crop=768, do_nlm=True):
    sl = central_crop(Q_f.shape[1:], crop)
    qs, ts, wts = Q_f[:, sl[0], sl[1]], T[:, sl[0], sl[1]], wt[sl[0], sl[1]]
    res = den.denoise_quad(qs, a, b)
    z_in, z_t, z_o = gat(qs, a, b), gat(ts, a, b), res["z_hat"]
    z_g = baselines_z(z_in, "gauss"); z_n = baselines_z(z_in, "nlm") if do_nlm else None
    smask = star_mask_from(ts) | ~wts
    sky = ~smask
    sig_ref = 1.0 / np.sqrt(max(neff_mean, 1.0))
    def noise_sigma(zz): return mad_sigma((zz - z_t)[:, sky])
    s_in, s_out = noise_sigma(z_in), noise_sigma(z_o)
    nrf = float(np.sqrt(max(s_in ** 2 - sig_ref ** 2, 1e-6) / max(s_out ** 2 - sig_ref ** 2, 1e-6)))
    lum_t = gat_inv(z_t, a, b).mean(0)
    lo, hi = np.percentile(lum_t, 1), np.percentile(lum_t, 99.7)
    def pq(zz):
        return G.psnr_ssim(gat_inv(zz, a, b).mean(0), lum_t, lo, hi)
    rows = {"raw": pq(z_in), "gaussian": pq(z_g), "ours": pq(z_o)}
    if z_n is not None: rows["nlm"] = pq(z_n)
    pk = G.star_catalog(lum_t, n=120)
    x_o = res["x_hat"].mean(0); x_i = qs.mean(0)
    phot = G.photometry_report(x_i, x_o, lum_t, pk)
    hf = dict(raw=G.hfr(x_i, pk), ours=G.hfr(x_o, pk), reference=G.hfr(lum_t, pk))
    hall = G.hallucination_index(z_o, z_t, res["sigma_z"], neff_mean, smask)
    hall_raw = G.hallucination_index(z_in, z_t, np.zeros_like(z_in), neff_mean, smask)
    cal_cov = float((np.abs(z_o - z_t)[:, sky] < np.sqrt(res["sigma_z"][:, sky] ** 2 + sig_ref ** 2)).mean())
    out = dict(noise_sigma_in=float(s_in), noise_sigma_out=float(s_out), noise_reduction_factor=nrf,
               psnr_ssim={k: dict(psnr_db=v[0], ssim=v[1]) for k, v in rows.items()}, photometry=phot, hfr_quad_px=hf,
               hallucination={k: v for k, v in hall.items() if k != "map"},
               hallucination_raw_baseline={k: v for k, v in hall_raw.items() if k != "map"}, uncertainty_coverage_1sigma=cal_cov)
    figs = dict(raw=gat_inv(z_in, a, b).mean(0), ours=x_o, ref=lum_t, gauss=gat_inv(z_g, a, b).mean(0),
                nlm=None if z_n is None else gat_inv(z_n, a, b).mean(0), excess=hall["map"].mean(0), sigma=np.median(res["sigma_z"], 0), lo=lo, hi=hi)
    return out, figs, (z_in, z_t, z_o, smask, sl)


def null_test(den, z_in, z_t, smask, a, b, neff_mean, win=128, nwin=6, seed=0):
    """Feed the network ONLY real sensor noise (frame minus reference, star-free windows) on a flat sky level.
    A trustworthy denoiser must return a featureless sky and invent no sources."""
    rng = np.random.default_rng(seed)
    C, H, W = z_in.shape
    sc = 1.0 / np.sqrt(1.0 + 1.0 / max(neff_mean, 1.0))
    ys = np.array([])
    for win in (win, 96, 64):
        cand = ndi.uniform_filter(smask.astype(np.float32), win) < 0.002
        if cand[win // 2:H - win // 2, win // 2:W - win // 2].any():
            ys, xs = np.nonzero(cand[win // 2:H - win // 2, win // 2:W - win // 2]); break
    if len(ys) == 0:
        return dict(note="no star-free windows")
    sel = rng.choice(len(ys), min(nwin, len(ys)), replace=False)
    stds_in, stds_out, n_in, n_out = [], [], 0, 0
    zlevel = np.median(z_in[:, ::4, ::4].reshape(C, -1), 1)[:, None, None]
    for i in sel:
        y0, x0 = ys[i], xs[i]
        n = (z_in - z_t)[:, y0:y0 + win, x0:x0 + win] * sc
        n = n - n.mean((1, 2), keepdims=True)
        zt = zlevel + n
        x_test = gat_inv(zt, a, b).astype(np.float32)
        o = den.denoise_quad(x_test, a, b)["z_hat"]
        sm_in = ndi.gaussian_filter(n.mean(0), 1.5); sm_out = ndi.gaussian_filter((o - o.mean((1, 2), keepdims=True)).mean(0), 1.5)
        thr = 3.5 * sm_in.std()
        from skimage.feature import peak_local_max
        n_in += len(peak_local_max(sm_in, min_distance=3, threshold_abs=thr)); n_out += len(peak_local_max(sm_out, min_distance=3, threshold_abs=thr))
        stds_in.append(float(n.std())); stds_out.append(float((o - o.mean((1, 2), keepdims=True)).std()))
    return dict(windows=int(len(sel)), noise_std_in=float(np.mean(stds_in)), output_std=float(np.mean(stds_out)),
                residual_texture_ratio=float(np.mean(stds_out) / np.mean(stds_in)), false_sources_raw_noise=int(n_in), false_sources_ours=int(n_out))


def injection_recovery(den, Q_f, a, b, hfr_quad, size=384, seed=0, snrs=(1, 2, 3, 5, 8, 12, 20, 40), per=14):
    """Inject point sources of known flux (with their own shot noise); measure completeness, flux bias, false detections."""
    rng = np.random.default_rng(seed)
    sl = central_crop(Q_f.shape[1:], size)
    q = Q_f[:, sl[0], sl[1]].copy()
    H, W = q.shape[1:]
    sig_psf = max(hfr_quad, 0.8) / 1.1774
    sky = float(np.median(q)); n_ap = np.pi * 4.0 ** 2
    sig_ap = np.sqrt(n_ap * (a.mean() * max(sky, 0) + b.mean()))
    lum0 = q.mean(0)
    smask = star_mask_from(q)
    def free_positions(n, tries=20000):
        pts = []
        for _ in range(tries):
            y, x = rng.integers(20, H - 20), rng.integers(20, W - 20)
            if not smask[y - 6:y + 7, x - 6:x + 7].any() and all(np.hypot(y - p[0], x - p[1]) > 22 for p in pts):
                pts.append((y, x))
                if len(pts) >= n: break
        return pts
    pos = free_positions(len(snrs) * per + 40)
    per = min(per, max((len(pos) - 20) // len(snrs), 0))
    if per < 2:
        return dict(note="not enough free sky for injection test")
    n_tot = len(snrs) * per
    inj, nul = pos[:n_tot], pos[n_tot:]
    yy, xx = np.mgrid[-10:11, -10:11]
    psf = np.exp(-(yy ** 2 + xx ** 2) / (2 * sig_psf ** 2)); psf /= psf.sum()
    flux = np.repeat(np.array(snrs) * sig_ap, per)
    qi = q.copy()
    for (y, x), F in zip(inj, flux):
        s = F * psf
        qi[:, y - 10:y + 11, x - 10:x + 11] += s + np.sqrt(a[:, None, None] * s) * rng.standard_normal((4, 21, 21)).astype(np.float32)
    out_i = den.denoise_quad(qi, a, b)["x_hat"].mean(0); out_c = den.denoise_quad(q, a, b)["x_hat"].mean(0)
    in_i = qi.mean(0)
    pk = np.array(inj); pn = np.array(nul)
    f_raw = G.aperture_flux(in_i, pk); f_out = G.aperture_flux(out_i, pk)
    n_raw = G.aperture_flux(q.mean(0), pn); n_out = G.aperture_flux(out_c, pn)
    thr = 3.0 * np.nanstd(n_raw)
    res = []
    for k, s in enumerate(snrs):
        sel = slice(k * per, (k + 1) * per)
        res.append(dict(snr=float(s), completeness_raw=float(np.nanmean(f_raw[sel] > thr)), completeness_ours=float(np.nanmean(f_out[sel] > thr)),
                        flux_ratio_raw=float(np.nanmedian(f_raw[sel] / flux[sel])), flux_ratio_ours=float(np.nanmedian(f_out[sel] / flux[sel])),
                        flux_scatter_raw=float(np.nanstd(f_raw[sel] / flux[sel])), flux_scatter_ours=float(np.nanstd(f_out[sel] / flux[sel]))))
    return dict(curve=res, false_detection_rate_raw=float(np.nanmean(n_raw > thr)), false_detection_rate_ours=float(np.nanmean(n_out > thr)),
                null_flux_std_raw=float(np.nanstd(n_raw)), null_flux_std_ours=float(np.nanstd(n_out)), threshold=float(thr))


def trail_test(den, Q_f, T, a, b, size=512, seed=0, min_len=50):
    """Inject synthetic satellite trails, detect them blind, remove them with the mask-aware network."""
    from .trainer import synth_trail
    rng = np.random.default_rng(seed)
    sl = central_crop(Q_f.shape[1:], size)
    q, t = Q_f[:, sl[0], sl[1]].copy(), T[:, sl[0], sl[1]]
    H, W = q.shape[1:]
    sky = max(float(np.median(q)), 0); sig = float(np.sqrt(a.mean() * sky + b.mean()))
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    ang = rng.uniform(0.2, 1.2); cx, cy = W * rng.uniform(0.4, 0.6), H * rng.uniform(0.4, 0.6)
    dist = np.abs(-(xx - cx) * np.sin(ang) + (yy - cy) * np.cos(ang))
    prof = np.exp(-dist ** 2 / (2 * 1.4 ** 2)); amp = 12 * sig
    s = amp * prof[None] * np.ones((4, 1, 1), np.float32)
    qi = q + s + np.sqrt(np.maximum(a[:, None, None] * s, 0)) * rng.standard_normal(q.shape).astype(np.float32)
    truth = prof * amp / sig > 0.4
    det = inf.detect_trails_single(qi, a, b, min_len)
    iou = float((det & truth).sum() / max((det | truth).sum(), 1))
    out_m = den.denoise_quad(qi, a, b, det)["x_hat"]; out_b = den.denoise_quad(qi, a, b, None)["x_hat"]
    foot = ndi.binary_dilation(truth, iterations=2)
    def resid(img): return float(np.sqrt(np.mean(((img - t)[:, foot] / sig) ** 2)))
    removed = lambda img: float(1.0 - (img - t)[:, truth].sum() / max(s[:, truth].sum(), 1e-9))
    return dict(detector_iou=iou, trail_peak_sigma=12.0, residual_rms_sigma_raw=resid(qi), residual_rms_sigma_masked=resid(out_m),
                residual_rms_sigma_blind=resid(out_b), flux_removed_masked=removed(out_m), flux_removed_blind=removed(out_b))


def background_test(den, Q_f, a, b, size=768, seed=0):
    rng = np.random.default_rng(seed)
    sl = central_crop(Q_f.shape[1:], size)
    q = Q_f[:, sl[0], sl[1]].copy(); H, W = q.shape[1:]
    sky = max(float(np.median(q)), 0); sig = float(np.sqrt(a.mean() * sky + b.mean()))
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    grad = 6 * sig * ((xx / W - 0.5) * 1.2 + (yy / H - 0.5) * 0.6)[None] + 4 * sig * np.exp(-((xx - W * 0.2) ** 2 + (yy - H * 0.8) ** 2) / (2 * (W * 0.35) ** 2))[None]
    blob = 1.2 * sig * np.exp(-((xx - W * 0.6) ** 2 + (yy - H * 0.35) ** 2) / (2 * 40.0 ** 2))[None]
    d0 = den.denoise_quad(q, a, b)["x_hat"]
    d1 = den.denoise_quad(q + grad, a, b)["x_hat"]
    d2 = den.denoise_quad(q + grad + blob, a, b)["x_hat"]
    bg0, bg1 = inf.extract_background(d0), inf.extract_background(d1)
    est = bg1 - bg0
    gz = grad - grad.mean((1, 2), keepdims=True)
    gerr = float(np.sqrt(np.mean((est - est.mean((1, 2), keepdims=True) - gz) ** 2)) / np.sqrt(np.mean(gz ** 2)))
    bg2 = inf.extract_background(d2)
    c1, c2 = inf.remove_background(d1, bg1), inf.remove_background(d2, bg2)
    reg = blob > 0.1 * blob.max()
    retained = float(((c2 - c1) * reg).sum() / (np.broadcast_to(blob, c2.shape) * reg).sum())
    return dict(gradient_recovery_error_rel=gerr, gradient_peak_sigma=float(np.ptp(grad.mean(0)) / sig),
                faint_extended_object_retained=retained, residual_gradient_rms_sigma=float(np.std((c1 - inf.remove_background(d0, bg0))[:, ::4, ::4]) / sig))


def equivalent_frames(den, R, Ms, load_frame, f, others, a, b, crop=768):
    """How many classical (mean-stacked) 60 s frames is ONE AI-cleaned frame worth?
    Reference' excludes frame f and every frame used in the classical stacks, so noise is independent."""
    from .register import warp_planes
    tset = [f] + list(others)
    Xs = {}
    for j in tset:
        Qj = load_frame(j)
        Xs[j] = (Qj, warp_planes(Qj, Ms[j])[0])
    g, o = R["g"], R["o"]
    S, N = R["S"].copy(), R["N"].copy()
    xn = {j: (Xs[j][1] - o[j][:, None, None]) / g[j][:, None, None] for j in tset}
    mj = {j: R["rej"][j] for j in tset}
    for j in tset:
        S -= np.where(mj[j], xn[j], 0.0); N -= mj[j]
    ref = S / np.maximum(N, 1)
    sl = central_crop(ref.shape[1:], crop)
    valid = (N.min(0) >= 5)[sl]
    sm = star_mask_from(ref[:, sl[0], sl[1]]) | ~valid
    sky = ~sm
    if sky.sum() < 2000:
        return dict(note="too few independent frames left for the reference", equivalent_frames=float("nan"), capped=False)
    def z(x): return gat(x[:, sl[0], sl[1]], a, b)
    zref = z(ref)
    def mse(x): return float(np.mean(((z(x) - zref)[:, sky]) ** 2))
    ks, ms = [], []
    run_s = np.zeros_like(ref); run_n = np.zeros_like(ref)
    for k, j in enumerate(tset, start=1):
        run_s += np.where(mj[j], xn[j], 0.0); run_n += mj[j]
        ks.append(k); ms.append(mse(np.where(run_n > 0, run_s / np.maximum(run_n, 1), ref)))
    ai = den.denoise_quad(Xs[f][0], a, b)["x_hat"]
    ai_ref = (warp_planes(ai, Ms[f])[0] - o[f][:, None, None]) / g[f][:, None, None]
    m_ai = mse(ai_ref)
    inv = 1.0 / np.array(ks, float)
    d, c = np.polyfit(inv, np.array(ms), 1)
    k_eff = d / (m_ai - c) if (m_ai - c) > 0.02 * d else float("inf")
    return dict(mse_classical={int(k): float(m) for k, m in zip(ks, ms)}, mse_ai_single_frame=float(m_ai),
                fit_floor=float(c), fit_slope=float(d), equivalent_frames=float(min(k_eff, 4.0 * len(tset))), capped=bool(not np.isfinite(k_eff) or k_eff > 4.0 * len(tset)),
                frames_in_test=len(tset))
