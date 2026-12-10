"""Inference: tiled network application, single-frame trail detection, background-glow removal, provenance."""
from __future__ import annotations
import numpy as np, torch
from scipy import ndimage as ndi
from .config import Config
from .model import build_model, forward_z
from .noise import gat, gat_inv, estimate_noise_single
from .stack import detect_trails
from .calib import mad_sigma


class Denoiser:
    def __init__(self, ckpt_path, device=None):
        self.device = torch.device(device or ("cuda" if torch.cuda.is_available() else "cpu"))
        ck = torch.load(ckpt_path, map_location="cpu", weights_only=False)
        cfg = Config()
        for k, v in ck["cfg"].items():
            if hasattr(cfg, k): setattr(cfg, k, tuple(v) if isinstance(getattr(cfg, k), tuple) else v)
        self.cfg = cfg
        self.model = build_model(cfg)
        self.model.load_state_dict(ck.get("ema", ck.get("model")))
        self.model.to(self.device).eval()
        self.amp = torch.bfloat16 if (self.device.type == "cuda" and torch.cuda.get_device_capability()[0] >= 8) else torch.float16

    @torch.no_grad()
    def _torch_tile(self, zt, zm, mt):
        """One tile through the PyTorch network. numpy in (zt (1,C,h,w), zm (1,C,1,1), mt (1,1,h,w)), numpy out ((C,h,w) x2)."""
        zt = torch.from_numpy(zt).to(self.device); mt = torch.from_numpy(mt).to(self.device); zm = torch.from_numpy(zm).to(self.device)
        with torch.autocast(device_type=self.device.type, dtype=self.amp, enabled=self.device.type == "cuda"):
            zh, lv = forward_z(self.model, zt, zm, mt)
        return zh[0].cpu().numpy(), lv[0].cpu().numpy()

    @torch.no_grad()
    def denoise_quad(self, q, a, b, mask=None, tile=512, overlap=48, progress=None, tile_forward=None):
        """q (4,H,W) calibrated linear planes. Returns dict with x_hat, sigma_x (linear units), z_hat, sigma_z.
        progress(fraction) is called after every tile. tile_forward(zt, zm, mt) -> (z_hat, logvar) replaces the PyTorch
        network call (used by the optional ONNX path); GAT, sky shift, tiling and blending stay shared."""
        tile_forward = tile_forward or self._torch_tile
        C, H, W = q.shape
        z = gat(q, a, b).astype(np.float32)
        zmed = np.median(z[:, ::4, ::4].reshape(C, -1), 1).astype(np.float32)
        m = np.zeros((1, H, W), np.float32) if mask is None else mask.astype(np.float32)[None]
        acc = np.zeros((C, H, W), np.float32); acv = np.zeros((C, H, W), np.float32); wacc = np.zeros((1, H, W), np.float32)
        step = tile - overlap
        ys = list(range(0, max(H - overlap, 1), step)); xs = list(range(0, max(W - overlap, 1), step))
        ramp = lambda n: np.minimum(np.minimum(np.arange(n) + 1, n - np.arange(n)), overlap // 2 + 1).astype(np.float32)
        n_tiles, k = max(len(ys) * len(xs), 1), 0
        zm_np = zmed.reshape(1, C, 1, 1)
        for y in ys:
            for x in xs:
                y1, x1 = min(y + tile, H), min(x + tile, W)
                y0, x0 = max(y1 - tile, 0), max(x1 - tile, 0)
                zh, lv = tile_forward(z[None, :, y0:y1, x0:x1], zm_np, m[None, :, y0:y1, x0:x1])
                wy, wx = ramp(y1 - y0), ramp(x1 - x0)
                wt = (wy[:, None] * wx[None, :])[None]
                acc[:, y0:y1, x0:x1] += zh * wt; acv[:, y0:y1, x0:x1] += np.exp(lv) * wt; wacc[:, y0:y1, x0:x1] += wt
                k += 1
                if progress is not None: progress(k / n_tiles)
        zh = acc / wacc; sz = np.sqrt(acv / wacc)
        from .noise import _ab
        a_ = _ab(a)
        return dict(x_hat=gat_inv(zh, a, b).astype(np.float32), sigma_z=sz.astype(np.float32), z_hat=zh,
                    sigma_x=(sz * a_ * np.maximum(zh, 0) / 2).astype(np.float32), z_in=z)


def detect_trails_single(q, a, b, min_len=50):
    z = gat(q, a, b)
    u = z.sum(0) / np.sqrt(z.shape[0])
    u = u - ndi.gaussian_filter(u, 15)
    s = mad_sigma(u[::2, ::2])
    return detect_trails(u / s, min_len)


def extract_background(x, protect_sigma=2.5, tiles=16, smooth=2.0):
    """Smooth additive sky model per plane from star/object-masked tile medians + thin-plate-spline fit with
    iterative rejection of tiles that contain extended signal. Returns (bg model, mask used)."""
    from scipy.interpolate import RBFInterpolator
    import cv2
    C, H, W = x.shape
    bg = np.zeros_like(x)
    th, tw = H // tiles, W // tiles
    for c in range(C):
        im = x[c]
        sm = ndi.gaussian_filter(im, 2)
        loc = ndi.gaussian_filter(im, 30)
        s = mad_sigma((sm - loc)[::3, ::3])
        obj = ndi.binary_dilation((sm - loc) > protect_sigma * s, iterations=4)
        pts, vals = [], []
        for i in range(tiles):
            for j in range(tiles):
                blk = im[i * th:(i + 1) * th, j * tw:(j + 1) * tw]; mk = ~obj[i * th:(i + 1) * th, j * tw:(j + 1) * tw]
                if mk.mean() < 0.3: continue
                pts.append(((j + 0.5) / tiles, (i + 0.5) / tiles)); vals.append(np.median(blk[mk]))
        pts = np.array(pts); vals = np.array(vals)
        keep = np.ones(len(vals), bool)
        for _ in range(4):
            rbf = RBFInterpolator(pts[keep], vals[keep], kernel="thin_plate_spline", smoothing=smooth * 1e-3 * keep.sum())
            res = vals - rbf(pts); sg = mad_sigma(res[keep])
            new = np.abs(res) < 2.5 * sg
            if (new == keep).all(): break
            keep = new
        g = 48
        gy, gx = np.mgrid[0:g, 0:g]
        coarse = rbf(np.stack([(gx.ravel() + 0.5) / g, (gy.ravel() + 0.5) / g], 1)).reshape(g, g).astype(np.float32)
        bg[c] = cv2.resize(coarse, (W, H), interpolation=cv2.INTER_CUBIC)
    return bg


def remove_background(x, bg):
    """Subtract the gradient but keep the mean sky level so the Poisson-Gaussian noise statistics stay consistent."""
    return x - bg + bg.mean((1, 2), keepdims=True)


def provenance(x_in, x_hat, sigma_z, trail_mask=None, unc_thresh=0.8):
    """0 measured (data-dominated) · 1 denoised · 2 inpainted (trail) · 3 uncertain (model unsure)."""
    prov = np.ones(x_hat.shape[1:], np.uint8)
    prov[np.median(sigma_z, 0) > unc_thresh] = 3
    if trail_mask is not None:
        prov[trail_mask] = 2
    return prov
