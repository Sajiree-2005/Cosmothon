"""Patch streaming, synthetic satellite-trail augmentation, loss, EMA and a resumable training loop."""
from __future__ import annotations
import os, time, glob, math, copy
import numpy as np
import torch
from torch.utils.data import IterableDataset, DataLoader, get_worker_info
from .noise import gat
from .model import build_model, forward_z
from . import io_utils as io


def synth_trail(shape, rng, a_c, sky_sigma):
    """Linear streak (satellite/plane) in linear units for 4 planes + its mask. shape=(P,P)."""
    P = shape[0]
    ang = rng.uniform(0, np.pi)
    cx, cy = rng.uniform(0.2, 0.8, 2) * P
    yy, xx = np.mgrid[0:P, 0:P].astype(np.float32)
    dist = np.abs(-(xx - cx) * np.sin(ang) + (yy - cy) * np.cos(ang))
    sig = rng.uniform(0.8, 2.2)
    prof = np.exp(-dist ** 2 / (2 * sig ** 2))
    if rng.random() < 0.3:                                  # flashing / tumbling satellite
        along = (xx - cx) * np.cos(ang) + (yy - cy) * np.sin(ang)
        prof = prof * (0.5 + 0.5 * np.sign(np.sin(along * rng.uniform(0.15, 0.5))))
    amp = np.exp(rng.uniform(np.log(1.5), np.log(60))) * sky_sigma
    col = rng.uniform(0.7, 1.2, 4).astype(np.float32)
    s = amp * prof[None] * col[:, None, None]
    mask = (prof * amp / sky_sigma > 0.4).astype(np.float32)
    return s.astype(np.float32), mask


class PatchStream(IterableDataset):
    def __init__(self, cache_dir, targets, cfg, train=True, seed=0):
        self.dir, self.targets, self.cfg, self.train, self.seed = cache_dir, list(targets), cfg, train, seed
        self.targets = [t for t in self.targets if os.path.exists(os.path.join(cache_dir, f"{t}_aux.npz"))]
        if not self.targets:
            raise RuntimeError("no patch caches found for: " + str(targets))
        self._open = None

    def _ensure(self):
        if self._open is None:
            self._open = {}
            for t in self.targets:
                aux = np.load(os.path.join(self.dir, f"{t}_aux.npz"))
                self._open[t] = dict(
                    x=np.load(os.path.join(self.dir, f"{t}_x.npy"), mmap_mode="r"),
                    t=np.load(os.path.join(self.dir, f"{t}_t.npy"), mmap_mode="r"),
                    w=np.load(os.path.join(self.dir, f"{t}_w.npy"), mmap_mode="r"),
                    tm=np.load(os.path.join(self.dir, f"{t}_tm.npy"), mmap_mode="r"),
                    a=aux["a"], b=aux["b"], zmed=aux["zmed"])

    def sample(self, rng, crop, augment):
        d = self._open[self.targets[rng.integers(len(self.targets))]]
        i = rng.integers(len(d["x"]))
        P = d["x"].shape[-1]
        c = P if crop >= P else crop
        y0, x0 = (0, 0) if c == P else (rng.integers(P - c + 1), rng.integers(P - c + 1))
        sl = (slice(None), slice(y0, y0 + c), slice(x0, x0 + c))
        x = np.array(d["x"][i][sl], np.float32); t = np.array(d["t"][i][sl], np.float32)
        w = np.array(d["w"][i][y0:y0 + c, x0:x0 + c], np.float32); tm = np.array(d["tm"][i][y0:y0 + c, x0:x0 + c], np.float32)
        a, b, zmed = d["a"], d["b"], d["zmed"][i]
        if augment:
            if tm.sum() == 0 and rng.random() < self.cfg.trail_aug_prob:
                sky = max(float(np.median(x)), 0.0)
                sig = float(np.sqrt(a.mean() * sky + b.mean()))
                s, tm = synth_trail((c, c), rng, a, sig)
                x = x + s + np.sqrt(np.maximum(a[:, None, None] * s, 0)) * rng.standard_normal(x.shape).astype(np.float32)
            if rng.random() < 0.5: x, t, w, tm = x[:, :, ::-1], t[:, :, ::-1], w[:, ::-1], tm[:, ::-1]
            if rng.random() < 0.5: x, t, w, tm = x[:, ::-1], t[:, ::-1], w[::-1], tm[::-1]
        z = gat(np.ascontiguousarray(x), a, b); zt = gat(np.ascontiguousarray(t), a, b)
        mask_in = np.ascontiguousarray(tm)
        if augment and rng.random() < self.cfg.mask_dropout:
            mask_in = np.zeros_like(mask_in)
        return (torch.from_numpy(z), torch.from_numpy(zt), torch.from_numpy(zmed.astype(np.float32))[:, None, None],
                torch.from_numpy(mask_in)[None], torch.from_numpy(np.ascontiguousarray(w))[None])

    def __iter__(self):
        self._ensure()
        wi = get_worker_info()
        rng = np.random.default_rng([self.seed, wi.id if wi else 0, int(time.time()) % 100000 if self.train else 7])
        while True:
            yield self.sample(rng, self.cfg.crop if self.train else 10 ** 6, self.train)


def reg_variance(zt, eps=0.25):
    """Registration-uncertainty-aware variance: a sub-pixel alignment error of `eps` px turns into a flux error
    proportional to the local gradient of the reference. Star edges are therefore trusted less than flat sky."""
    gy = torch.zeros_like(zt); gx = torch.zeros_like(zt)
    gy[..., 1:-1, :] = 0.5 * (zt[..., 2:, :] - zt[..., :-2, :]); gx[..., :, 1:-1] = 0.5 * (zt[..., :, 2:] - zt[..., :, :-2])
    return (eps ** 2) * (gx ** 2 + gy ** 2)


def losses(zh, lv, zt, w, tvar=1.0 / 30):
    e = zh - zt
    ve = reg_variance(zt)
    wt = w.expand_as(e) / torch.sqrt(1.0 + ve)
    l1 = (torch.sqrt(e * e + 1e-6) * wt).sum() / wt.sum()
    var = torch.exp(lv) + tvar + ve
    nll = (0.5 * (e.detach() ** 2 / var + torch.log(var)) * w.expand_as(e)).sum() / w.expand_as(e).sum()
    return l1, nll


class EMA:
    def __init__(self, model, decay):
        self.m = copy.deepcopy(model).eval(); self.decay = decay
        for p in self.m.parameters(): p.requires_grad_(False)

    @torch.no_grad()
    def update(self, model):
        for pe, p in zip(self.m.parameters(), model.parameters()):
            pe.mul_(self.decay).add_(p.detach(), alpha=1 - self.decay)


@torch.no_grad()
def validate(model, loader_iter, n_batches, device, amp_dtype):
    model.eval()
    rin, rout, cov, nll_t = [], [], [], []
    for _ in range(n_batches):
        z, zt, zmed, mask, w = [t.to(device) for t in next(loader_iter)]
        with torch.autocast(device_type=device.type, dtype=amp_dtype, enabled=device.type == "cuda"):
            zh, lv = forward_z(model, z, zmed, mask)
        wt = w.expand_as(z) / (1.0 + reg_variance(zt))
        rin.append((((z - zt) ** 2 * wt).sum() / wt.sum()).item())
        rout.append((((zh - zt) ** 2 * wt).sum() / wt.sum()).item())
        sd = torch.sqrt(torch.exp(lv) + 1 / 30 + reg_variance(zt))
        cov.append((((zh - zt).abs() < sd).float() * wt).sum().item() / wt.sum().item())
    return dict(rmse_in=float(np.sqrt(np.mean(rin))), rmse_out=float(np.sqrt(np.mean(rout))),
                gain=float(np.sqrt(np.mean(rin)) / np.sqrt(np.mean(rout))), coverage_1sigma=float(np.mean(cov)))


def train(cfg, train_targets, val_targets, cache_dir, ckpt_dir, log=io.log, device=None, num_workers=2):
    device = device or torch.device("cuda" if torch.cuda.is_available() else "cpu")
    amp_dtype = torch.bfloat16 if (device.type == "cuda" and torch.cuda.get_device_capability()[0] >= 8) else torch.float16
    torch.manual_seed(cfg.seed); np.random.seed(cfg.seed)
    model = build_model(cfg).to(device).to(memory_format=torch.channels_last)
    ema = EMA(model, cfg.ema_decay)
    opt = torch.optim.AdamW(model.parameters(), lr=cfg.lr, weight_decay=1e-4, betas=(0.9, 0.9))
    scaler = torch.amp.GradScaler("cuda", enabled=device.type == "cuda" and amp_dtype == torch.float16)
    last, best_p = os.path.join(ckpt_dir, "last.pt"), os.path.join(ckpt_dir, "best.pt")
    step, best = 0, float("inf")
    if os.path.exists(last):
        ck = torch.load(last, map_location=device, weights_only=False)
        model.load_state_dict(ck["model"]); ema.m.load_state_dict(ck["ema"]); opt.load_state_dict(ck["opt"])
        if "scaler" in ck: scaler.load_state_dict(ck["scaler"])
        step, best = ck["step"], ck.get("best", best)
        log(f"resumed from step {step} (best val rmse {best:.4f})")
    if step >= cfg.max_steps:
        log("training already complete"); return ema.m
    ds = PatchStream(cache_dir, train_targets, cfg, True, seed=cfg.seed + step)
    dl = DataLoader(ds, batch_size=cfg.batch, num_workers=num_workers, pin_memory=device.type == "cuda",
                    persistent_workers=num_workers > 0, prefetch_factor=4 if num_workers > 0 else None)
    vds = PatchStream(cache_dir, val_targets, cfg, False, seed=0)
    vl = DataLoader(vds, batch_size=8, num_workers=0)
    it = iter(dl)
    warm = 500
    def lr_at(s): return cfg.lr * min(1.0, (s + 1) / warm) * (0.5 * (1 + math.cos(math.pi * min(s / cfg.max_steps, 1.0))) * 0.999 + 0.001)
    t0 = time.time(); run = []
    def save(tag_best=False):
        ck = dict(model=model.state_dict(), ema=ema.m.state_dict(), opt=opt.state_dict(), scaler=scaler.state_dict(),
                  step=step, best=best, cfg=cfg.__dict__)
        tmp = last + ".tmp"; torch.save(ck, tmp); os.replace(tmp, last)
    while step < cfg.max_steps:
        model.train()
        for gp in opt.param_groups: gp["lr"] = lr_at(step)
        z, zt, zmed, mask, w = [t.to(device, non_blocking=True) for t in next(it)]
        with torch.autocast(device_type=device.type, dtype=amp_dtype, enabled=device.type == "cuda"):
            zh, lv = forward_z(model, z, zmed, mask)
        l1, nll = losses(zh, lv, zt, w)
        loss = l1 + 0.05 * nll
        opt.zero_grad(set_to_none=True)
        scaler.scale(loss).backward()
        scaler.unscale_(opt); torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        scaler.step(opt); scaler.update(); ema.update(model)
        step += 1; run.append(l1.item())
        if step % 100 == 0:
            log(f"step {step}/{cfg.max_steps}  L1 {np.mean(run[-100:]):.4f}  lr {lr_at(step):.2e}  {(time.time() - t0) / 60:.1f} min")
        if step % cfg.val_every == 0 or step == cfg.max_steps:
            v = validate(ema.m, iter(vl), 12, device, amp_dtype)
            log(f"  VAL (held-out targets) rmse in {v['rmse_in']:.3f} -> out {v['rmse_out']:.3f}  gain x{v['gain']:.2f}  1-sigma coverage {v['coverage_1sigma']:.2f}")
            if v["rmse_out"] < best:
                best = v["rmse_out"]; tmp = best_p + ".tmp"
                torch.save(dict(ema=ema.m.state_dict(), cfg=cfg.__dict__, step=step, val=v), tmp); os.replace(tmp, best_p)
        if step % cfg.ckpt_every == 0:
            save()
        if (time.time() - t0) > cfg.train_minutes * 60 and step < cfg.max_steps:
            save(); log(f"time budget reached at step {step}: checkpoint saved. Re-run this cell to continue."); return ema.m
    save(); log("training finished")
    return ema.m
