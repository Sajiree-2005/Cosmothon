"""Central configuration. Every artefact lives under <root>/<project> so runs resume from Drive."""
from __future__ import annotations
import json, os
from dataclasses import dataclass, field, asdict


@dataclass
class Config:
    # ---- locations -------------------------------------------------------------
    root: str = "/content/drive/MyDrive/astroverity_workspace"
    project: str = "AstroVerity"
    scratch: str = "/content/av_scratch"          # fast local disk (raw extraction + patch cache)
    bayer: str = ""                               # "" = read from FITS header (BAYERPAT)
    # ---- data ------------------------------------------------------------------
    holdout_targets: tuple = ("M13", "M51", "Helix", "Pacman")   # never used for training
    max_frames_per_target: int = 0                # 0 = use all frames
    min_good_frames: int = 8
    # ---- ingest ----------------------------------------------------------------
    reject_k_pos: float = 3.5                     # sigma for positive outliers (satellites, cosmics)
    reject_k_neg: float = 5.0
    flux_tolerance: float = 0.04                  # fractional tolerance protecting star cores
    trail_min_len: int = 50                       # quad-plane pixels
    patch: int = 96                               # quad-plane patch size stored in cache
    patches_per_target: int = 48
    # ---- model -----------------------------------------------------------------
    width: int = 32
    enc_blocks: tuple = (2, 2, 4, 8)
    mid_blocks: int = 12
    dec_blocks: tuple = (2, 2, 2, 2)
    # ---- training --------------------------------------------------------------
    crop: int = 64
    batch: int = 32
    lr: float = 1e-3
    max_steps: int = 40000
    train_minutes: float = 80.0                   # wall-clock budget per session
    ema_decay: float = 0.999
    ckpt_every: int = 500
    val_every: int = 1000
    trail_aug_prob: float = 0.30
    mask_dropout: float = 0.25
    seed: int = 1234
    persist_cache: bool = True                    # keep a float16 copy of the patch cache on Drive (skipped if Drive is nearly full)
    min_free_gb_for_cache: float = 10.0

    # ---- derived paths ---------------------------------------------------------
    @property
    def proj(self): return os.path.join(self.root, self.project)
    def path(self, *p):
        d = os.path.join(self.proj, *p)
        return d
    def make_dirs(self):
        for s in ("calib", "targets", "checkpoints", "reports", "logs", "src", "export", "outputs"):
            os.makedirs(self.path(s), exist_ok=True)
        os.makedirs(self.scratch, exist_ok=True)
        return self

    def save(self):
        with open(self.path("config.json"), "w") as f:
            json.dump(asdict(self), f, indent=2)

    @classmethod
    def load(cls, root=None):
        c = cls() if root is None else cls(root=root)
        p = c.path("config.json")
        if os.path.exists(p):
            d = json.load(open(p))
            for k, v in d.items():
                if hasattr(c, k):
                    setattr(c, k, tuple(v) if isinstance(getattr(c, k), tuple) else v)
        return c
