"""Resumable stage runners. Every stage checkpoints to Drive, so re-running a cell resumes instead of restarting."""
from __future__ import annotations
import os, shutil, time, json, glob, zlib
import numpy as np
from .config import Config
from . import io_utils as io, calib as C_, data, trainer, infer as inf, evaluate as ev, stack as st, viz
from .dataset import DatasetIndex


def setup(root, **over):
    cfg = Config.load(root)
    for k, v in over.items(): setattr(cfg, k, v)
    cfg.make_dirs(); cfg.save()
    io.set_log(cfg.path("logs", "run.log"))
    return cfg


def split_targets(cfg, names):
    hold = [t for t in cfg.holdout_targets if t in names]
    if len(hold) < 2:   # folder names differ: fall back to a deterministic hash split
        hold = sorted(names, key=lambda n: zlib.crc32(n.encode()))[: max(2, len(names) // 7)]
    return [t for t in names if t not in hold], sorted(hold)


def stage_calibration(cfg, index, force=False):
    p, rp = cfg.path("calib", "calibration.npz"), cfg.path("calib", "calibration_report.json")
    if os.path.exists(p) and os.path.exists(rp) and not force:
        z = np.load(p); rep = io.load_json(rp)
        io.log("calibration loaded from checkpoint:", rep["audit"]["note"])
        return {"dark": z["dark"], "flat_q": z["flat_q"], "defects": z["defects"], "hot_top": z["hot_top"]}, rep["audit"], rep["pattern"]
    need = [k for k in ("bias", "dark", "flat") if k not in index.calib]
    if need:
        raise RuntimeError(f"missing master calibration frames: {need}. Found: {sorted(index.calib)}")
    loc = {k: index.stage(index.calib[k], os.path.join(cfg.scratch, "calib")) for k in ("bias", "dark", "flat")}
    arrs = {k: io.to_unit(io.read_fits(loc[k])[0]) for k in loc}
    names = index.target_names()
    samples, pattern, hdr0 = [], cfg.bayer, None
    for t in names[:: max(1, len(names) // 8)][:8]:
        ents = index.targets[t]
        f = index.stage(ents[min(1, len(ents) - 1)], os.path.join(cfg.scratch, "audit", t))
        raw, hdr = io.read_light(f)
        samples.append(raw); hdr0 = hdr0 or hdr
    if not pattern:
        pattern = io.effective_pattern(str(hdr0.get("BAYERPAT", "RGGB")), int(hdr0.get("XBAYROFF", 0)), int(hdr0.get("YBAYROFF", 0)))
    cal = C_.build_calibration(arrs["bias"], arrs["dark"], arrs["flat"], pattern)
    audit = C_.audit_calibration(samples, cal, pattern)
    if not audit["use_dark"]:
        cal["defects"] = C_.detect_defects_from_lights(samples, pattern)
    io.log("calibration audit:", json.dumps(audit))
    io.atomic_savez(p, dark=cal["dark"], flat_q=cal["flat_q"], defects=cal["defects"], hot_top=cal["hot_top"])
    io.save_json(rp, dict(audit=audit, pattern=pattern, defects=int(len(cal["defects"])),
                          light_header={k: hdr0.get(k) for k in ("INSTRUME", "TELESCOP", "EXPTIME", "CCD-TEMP", "GAIN", "OFFSET", "BAYERPAT")}))
    shutil.rmtree(os.path.join(cfg.scratch, "audit"), ignore_errors=True)
    return cal, audit, pattern


def _cache_files(t):
    return [f"{t}_x.npy", f"{t}_t.npy", f"{t}_w.npy", f"{t}_tm.npy", f"{t}_aux.npz"]


def stage_ingest(cfg, index, cal, flags, pattern, targets, hold):
    cache = os.path.join(cfg.scratch, "cache"); os.makedirs(cache, exist_ok=True)
    dcache = cfg.path("cache")
    try:
        free_gb = shutil.disk_usage(cfg.root).free / 1e9
    except Exception:
        free_gb = 0.0
    persist = bool(cfg.persist_cache and free_gb >= cfg.min_free_gb_for_cache)
    io.log(f"Drive free space {free_gb:.1f} GB -> patch cache persisted to Drive: {persist}")
    if persist: os.makedirs(dcache, exist_ok=True)
    for i, t in enumerate(targets):
        od = cfg.path("targets", t)
        have_meta = os.path.exists(os.path.join(od, "meta.json"))
        if have_meta and os.path.exists(os.path.join(cache, f"{t}_aux.npz")):
            io.log(f"[{t}] already ingested ({i + 1}/{len(targets)})"); continue
        if have_meta and all(os.path.exists(os.path.join(dcache, f)) for f in _cache_files(t)):
            for f in _cache_files(t): shutil.copyfile(os.path.join(dcache, f), os.path.join(cache, f))
            io.log(f"[{t}] patch cache restored from Drive ({i + 1}/{len(targets)})"); continue
        io.log(f"[{t}] ingest {i + 1}/{len(targets)}")
        files = index.stage_target(t, os.path.join(cfg.scratch, "raw"), cfg.max_frames_per_target)
        try:
            data.ingest_target(t, files, cal, flags, pattern, cfg, od, cache, is_holdout=t in hold)
            if persist:
                for f in _cache_files(t):
                    if os.path.exists(os.path.join(cache, f)):
                        shutil.copyfile(os.path.join(cache, f), os.path.join(dcache, f + ".part")); os.replace(os.path.join(dcache, f + ".part"), os.path.join(dcache, f))
        finally:
            shutil.rmtree(os.path.join(cfg.scratch, "raw", t), ignore_errors=True)
    return cache


def camera_profile(cfg, targets, pattern, flags):
    A, B = [], []
    for t in targets:
        m = io.load_json(cfg.path("targets", t, "meta.json"))
        if m: A.append(m["a"]); B.append(m["b"])
    prof = dict(a=np.median(np.array(A), 0).tolist(), b=np.median(np.array(B), 0).tolist(), pattern=pattern, calibration_flags=flags,
                n_targets=len(A), note="median Poisson-Gaussian noise model (var = a*signal + b, normalised 0-1 units) per CFA plane R,G1,G2,B")
    io.save_json(cfg.path("export", "camera_profile.json"), prof)
    return prof


def stage_evaluate(cfg, index, cal, flags, pattern, den, hold, frames_per_target=3, crop=768, do_nlm=True):
    out_json = cfg.path("reports", "metrics.json")
    allm, figs = (io.load_json(out_json, {}) or {}), {}
    for t in hold:
        od = cfg.path("targets", t)
        if t in allm and allm[t] and os.path.exists(cfg.path("reports", f"figdata_{t}.npz")):
            io.log(f"[{t}] evaluation already done (delete reports/metrics.json to redo)"); continue
        if not os.path.exists(os.path.join(od, "meta.json")):
            io.log(f"[{t}] not ingested, skipping"); continue
        R, Ms, meta = ev.load_state(od)
        q = np.array([f["quality"] for f in meta["frames"]]); tp = np.array([f["trail_px"] for f in meta["frames"]])
        order = [i for i in np.argsort(-q) if tp[i] == 0][:frames_per_target]
        files = index.stage_target(t, os.path.join(cfg.scratch, "raw_eval"), 0)
        byname = {os.path.basename(f): f for f in files}
        rows = []
        for fi in order:
            Q = C_.calibrate_mosaic(io.read_light(byname[meta["files"][fi]])[0], cal, pattern, flags["use_dark"], flags["use_flat"])
            T, wt = st.reference_in_frame(R, fi, Q, Ms[fi])
            neff = float(np.mean(R["N"]) - 1)
            a, b = R["a"], R["b"]
            o, fg, (z_in, z_t, z_o, smask, sl) = ev.evaluate_frame(den, Q, T, wt, a, b, neff, crop, do_nlm)
            o["frame"] = meta["files"][fi]; rows.append(o)
            if t not in figs: figs[t] = fg
            if len(rows) == 1:
                o["null_test"] = ev.null_test(den, z_in, z_t, smask, a, b, neff)
                o["injection_recovery"] = ev.injection_recovery(den, Q, a, b, max(0.9, o["hfr_quad_px"]["ours"] if np.isfinite(o["hfr_quad_px"]["ours"]) else 1.8))
                o["trail_injection_test"] = ev.trail_test(den, Q, T, a, b)
                o["background_test"] = ev.background_test(den, Q, a, b)
        allm[t] = rows
        shutil.rmtree(os.path.join(cfg.scratch, "raw_eval", t), ignore_errors=True)
        np.savez_compressed(cfg.path("reports", f"figdata_{t}.npz"), **{k: v for k, v in figs[t].items() if v is not None})
        io.save_json(out_json, allm)
        io.log(f"[{t}] evaluated {len(rows)} frames")
    return allm


def summarise(allm):
    def mean(path):
        v = []
        for rows in allm.values():
            for r in rows:
                x = r
                try:
                    for k in path: x = x[k]
                    v.append(float(x))
                except Exception: pass
        return float(np.mean(v)) if v else float("nan")
    s = {
        "noise_reduction_factor": mean(["noise_reduction_factor"]),
        "psnr_raw_db": mean(["psnr_ssim", "raw", "psnr_db"]), "psnr_ours_db": mean(["psnr_ssim", "ours", "psnr_db"]),
        "psnr_nlm_db": mean(["psnr_ssim", "nlm", "psnr_db"]), "psnr_gauss_db": mean(["psnr_ssim", "gaussian", "psnr_db"]),
        "ssim_raw": mean(["psnr_ssim", "raw", "ssim"]), "ssim_ours": mean(["psnr_ssim", "ours", "ssim"]),
        "photometry_flux_ratio_ours": mean(["photometry", "denoised", "median_ratio"]), "photometry_flux_ratio_raw": mean(["photometry", "raw", "median_ratio"]),
        "photometry_scatter_pct_ours": mean(["photometry", "denoised", "scatter_pct"]), "photometry_scatter_pct_raw": mean(["photometry", "raw", "scatter_pct"]),
        "hfr_ratio_ours_vs_raw": mean(["hfr_quad_px", "ours"]) / mean(["hfr_quad_px", "raw"]),
        "excess_structure_pct_sky_ours": mean(["hallucination", "excess_pct_sky"]), "excess_structure_pct_sky_raw": mean(["hallucination_raw_baseline", "excess_pct_sky"]),
        "uncertainty_coverage_1sigma": mean(["uncertainty_coverage_1sigma"]),
        "null_test_texture_ratio": mean(["null_test", "residual_texture_ratio"]),
        "null_test_false_sources": mean(["null_test", "false_sources_ours"]),
        "false_detection_rate_ours": mean(["injection_recovery", "false_detection_rate_ours"]),
        "trail_detector_iou": mean(["trail_injection_test", "detector_iou"]),
        "trail_flux_removed_masked": mean(["trail_injection_test", "flux_removed_masked"]),
        "background_gradient_recovery_error": mean(["background_test", "gradient_recovery_error_rel"]),
        "faint_extended_object_retained": mean(["background_test", "faint_extended_object_retained"]),
    }
    return s


def stage_export(cfg, targets, pattern, flags):
    import torch
    prof = camera_profile(cfg, targets, pattern, flags)
    best = cfg.path("checkpoints", "best.pt")
    ck = torch.load(best, map_location="cpu", weights_only=False)
    out = cfg.path("export", "astroverity_model.pt")
    torch.save(dict(ema=ck["ema"], cfg=ck["cfg"], step=ck.get("step"), val=ck.get("val"), profile=prof), out)
    io.log("exported model ->", out)
    try:
        from .model import build_model
        cfg2 = Config()
        for k, v in ck["cfg"].items():
            if hasattr(cfg2, k): setattr(cfg2, k, tuple(v) if isinstance(getattr(cfg2, k), tuple) else v)
        m = build_model(cfg2); m.load_state_dict(ck["ema"]); m.eval()
        class W(torch.nn.Module):
            def __init__(s, m): super().__init__(); s.m = m
            def forward(s, z, zmed, mask):
                r, lv = s.m(torch.cat([z - zmed, mask], 1)); return z + r, lv.clamp(-8, 6)
        z = torch.randn(1, 4, 512, 512); zm = torch.zeros(1, 4, 1, 1); mk = torch.zeros(1, 1, 512, 512)
        torch.onnx.export(W(m), (z, zm, mk), cfg.path("export", "astroverity_512.onnx"), opset_version=17,
                          input_names=["z", "zmed", "mask"], output_names=["z_hat", "logvar"], dynamic_axes={"z": {0: "b"}, "zmed": {0: "b"}, "mask": {0: "b"}}, dynamo=False)
        io.log("ONNX exported (fixed 512x512 tiles, dynamic batch)")
    except Exception as e:
        io.log("ONNX export skipped:", repr(e)[:200])
    return prof
