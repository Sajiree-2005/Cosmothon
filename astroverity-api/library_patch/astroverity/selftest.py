"""30-second plumbing check on synthetic sensor data. Writes ONLY to a scratch folder (never to the project on Drive)."""
from __future__ import annotations
import os, shutil, zipfile
import numpy as np


def run_selftest(workdir="/content/av_selftest"):
    from . import synth, io_utils as io, stages, dataset, trainer, infer
    shutil.rmtree(workdir, ignore_errors=True); root = os.path.join(workdir, "root"); os.makedirs(root + "/DS/Calibration_frames")
    bias, dark, flat, truth = synth.make_calibration(160)
    for n, a in zip(("Bias", "Dark", "Flat"), (bias, dark, flat)):
        io.write_fits(f"{root}/DS/Calibration_frames/Master_{n}.fit", a)
    for k, n in enumerate(["A1", "A2", "A3", "A4"]):
        synth.make_target(f"{root}/DS/{n}", 10, 160, truth, seed=20 + k, trails=(3,) if k % 2 == 0 else ())
    cfg = stages.setup(root, scratch=os.path.join(workdir, "scratch"), holdout_targets=("A3", "A4"), patch=48, patches_per_target=8,
                       crop=40, batch=8, width=8, enc_blocks=(1, 1, 1, 1), mid_blocks=1, dec_blocks=(1, 1, 1, 1), max_steps=60, val_every=30, ckpt_every=30)
    idx = dataset.DatasetIndex(root); names = idx.target_names(); tr, ho = stages.split_targets(cfg, names)
    cal, audit, pattern = stages.stage_calibration(cfg, idx)
    flags = {"use_dark": audit["use_dark"], "use_flat": audit["use_flat"]}
    stages.stage_ingest(cfg, idx, cal, flags, pattern, names, ho)
    trainer.train(cfg, tr, ho, os.path.join(cfg.scratch, "cache"), cfg.path("checkpoints"), num_workers=0)
    stages.stage_export(cfg, names, pattern, flags)
    den = infer.Denoiser(cfg.path("export", "astroverity_model.pt"))
    allm = stages.stage_evaluate(cfg, idx, cal, flags, pattern, den, ho, frames_per_target=1, crop=120, do_nlm=False)
    ok = bool(allm) and all(len(v) > 0 for v in allm.values())
    print("SELFTEST", "PASSED" if ok else "FAILED")
    shutil.rmtree(workdir, ignore_errors=True)
    return ok
