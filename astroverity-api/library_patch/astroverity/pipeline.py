"""User-facing pipeline used by the backend: one frame or a stack in, calibrated + cleaned images and a trust report out.

Every public method accepts an optional progress(stage, fraction) callback. `stage` is one of calibrate, align, noise,
denoise, trails, background, verify and `fraction` is progress within that stage (0..1). The callback may raise to abort
the run (the service uses this for cancellation). Omitting it keeps the previous behaviour.
"""
from __future__ import annotations
import os, json, time
import numpy as np
from . import calib as C_, register as rg, stack as st, infer as inf, io_utils as io, viz
from .config import Config
from .io_utils import report as _p
from .noise import estimate_noise_single


class AstroVerity:
    def __init__(self, project_dir, device=None, model_name="astroverity_model.pt"):
        self.dir = project_dir
        prof = io.load_json(os.path.join(project_dir, "export", "camera_profile.json"), {})
        self.profile = prof
        self.pattern = prof.get("pattern", "RGGB")
        self.flags = prof.get("calibration_flags", {"use_dark": True, "use_flat": True})
        z = np.load(os.path.join(project_dir, "calib", "calibration.npz"))
        self.cal = {"dark": z["dark"], "flat_q": z["flat_q"], "defects": z["defects"]}
        self.den = inf.Denoiser(os.path.join(project_dir, "export", model_name), device)
        self.a = np.array(prof["a"], np.float32); self.b = np.array(prof["b"], np.float32)

    # ------------------------------------------------------------------------------------------------
    def calibrate(self, path):
        raw, hdr = io.read_light(path)
        return C_.calibrate_mosaic(raw, self.cal, self.pattern, self.flags["use_dark"], self.flags["use_flat"]), hdr

    def _finish(self, q_in, res, trail, remove_bg, out_dir, stem, extra, progress=None):
        x = res["x_hat"]
        _p(progress, "background", 0.0)
        bg = inf.extract_background(x) if remove_bg else np.zeros_like(x)
        x_clean = inf.remove_background(x, bg) if remove_bg else x
        _p(progress, "background", 1.0)
        _p(progress, "verify", 0.0)
        prov = inf.provenance(q_in, x, res["sigma_z"], trail)
        os.makedirs(out_dir, exist_ok=True)
        io.write_fits(os.path.join(out_dir, stem + "_clean_cfa.fits"), io.merge_quad(x_clean, self.pattern),
                      {"PROGRAM": "AstroVerity", "BAYERPAT": self.pattern, "HISTORY": "dark/flat calibrated, AI denoised, background flattened"})
        _p(progress, "verify", 0.3)
        viz.save_png(os.path.join(out_dir, stem + "_before.png"), viz.auto_stretch(viz.quad_to_rgb(q_in)))
        viz.save_png(os.path.join(out_dir, stem + "_after.png"), viz.auto_stretch(viz.quad_to_rgb(x_clean)))
        _p(progress, "verify", 0.6)
        viz.save_png(os.path.join(out_dir, stem + "_provenance.png"), viz.provenance_rgb(prov))
        unc = np.clip(np.median(res["sigma_z"], 0) / 1.0, 0, 1)
        viz.save_png(os.path.join(out_dir, stem + "_uncertainty.png"), unc)
        if remove_bg:
            viz.save_png(os.path.join(out_dir, stem + "_background.png"), viz.background_rgb(bg))
        rep = dict(extra, pixels_inpainted_pct=float(100 * (prov == 2).mean()), pixels_uncertain_pct=float(100 * (prov == 3).mean()),
                   median_uncertainty_sigma=float(np.median(res["sigma_z"])))
        io.save_json(os.path.join(out_dir, stem + "_report.json"), rep)
        _p(progress, "verify", 1.0)
        return dict(clean=x_clean, before=q_in, provenance=prov, background=bg, uncertainty=res["sigma_z"], report=rep)

    def denoise_frame(self, path, out_dir, remove_trails=True, remove_background=True, blind_noise=False,
                      progress=None, tile_forward=None):
        t0 = time.time()
        _p(progress, "calibrate", 0.0)
        q, hdr = self.calibrate(path)
        _p(progress, "calibrate", 1.0)
        _p(progress, "noise", 0.0)
        a, b = (estimate_noise_single(q) if blind_noise else (self.a, self.b))
        _p(progress, "noise", 1.0)
        trail = None
        if remove_trails:
            _p(progress, "trails", 0.0)
            trail = inf.detect_trails_single(q, a, b)
            _p(progress, "trails", 1.0)
        res = self.den.denoise_quad(q, a, b, trail, progress=lambda f: _p(progress, "denoise", f), tile_forward=tile_forward)
        stem = os.path.splitext(os.path.basename(path))[0]
        return self._finish(q, res, trail, remove_background, out_dir, stem,
                            dict(mode="single_frame", file=os.path.basename(path), trail_pixels=int(0 if trail is None else trail.sum()),
                                 seconds=time.time() - t0, a=a, b=b), progress)

    def process_stack(self, paths, out_dir, remove_background=True, name="stack", progress=None):
        t0 = time.time()
        cfg = Config()
        n = len(paths)
        Q = []
        for i, p in enumerate(paths):
            Q.append(self.calibrate(p)[0]); _p(progress, "calibrate", (i + 1) / n)
        _p(progress, "align", 0.0)
        Ms, X, V, info, ref = rg.register_all(Q, progress=progress)
        R = st.build_stack(X, V, Q, Ms, cfg, progress=progress)
        del Q, X, V   # free the per-frame copies before the network pass (largest memory consumer)
        N = np.maximum(R["N"], 1.0)
        master = (R["S"] / N).astype(np.float32)
        # a stack of N frames is Poisson-Gaussian with (a,b)/N -> the same network applies at any noise level
        res = self.den.denoise_quad(master, R["a"][:, None, None] / N, R["b"][:, None, None] / N, None,
                                    progress=lambda f: _p(progress, "denoise", f))
        trails = int(sum(t.any() for t in R["trails"]))
        out = self._finish(master, res, None, remove_background, out_dir, name,
                           dict(mode="stack", frames=n, frames_with_trails_removed=trails,
                                trail_pixels=int(sum(int(t.sum()) for t in R["trails"])),
                                reject_fraction_pct=float(100 * (1 - R["N"].mean() / n)), seconds=time.time() - t0,
                                a=R["a"], b=R["b"]), progress)
        out["stack_only"] = master
        return out
