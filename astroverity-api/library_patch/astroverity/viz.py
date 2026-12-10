"""Display helpers: superpixel RGB, linked asinh stretch, PNG writers, provenance colouring."""
from __future__ import annotations
import numpy as np, cv2


def quad_to_rgb(q):
    return np.stack([q[0], 0.5 * (q[1] + q[2]), q[3]], -1).astype(np.float32)


def auto_stretch(rgb, beta=60.0, black_pct=0.5, white_pct=99.8):
    img = rgb.copy()
    med = np.median(img.reshape(-1, 3), 0)
    img = img - med + med.mean()                      # neutral background
    lo = np.percentile(img, black_pct); hi = np.percentile(img, white_pct)
    y = np.clip((img - lo) / max(hi - lo, 1e-12), 0, None)
    y = np.arcsinh(beta * y) / np.arcsinh(beta)
    return np.clip(y, 0, 1)


def save_png(path, img01):
    a = (np.clip(img01, 0, 1) * 255).astype(np.uint8)
    if a.ndim == 3:
        a = a[..., ::-1]
    cv2.imwrite(path, a)


def provenance_rgb(prov):
    pal = np.array([[40, 160, 60], [70, 110, 190], [220, 60, 60], [240, 190, 40]], np.uint8)   # measured/denoised/inpainted/uncertain
    return pal[prov]


def background_rgb(bg):
    """Visualise the glow that was removed (additive sky model, (4,H,W)): relative to its mean, percentile-stretched."""
    rgb = quad_to_rgb(bg)
    rgb = rgb - rgb.mean((0, 1), keepdims=True)
    lo, hi = np.percentile(rgb, [0.5, 99.5])
    return np.clip((rgb - lo) / max(hi - lo, 1e-12), 0, 1)
