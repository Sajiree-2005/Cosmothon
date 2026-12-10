"""FITS I/O, atomic writes, logging, Bayer (CFA) helpers."""
from __future__ import annotations
import json, os, time, tempfile
import numpy as np

CH = ("R", "G1", "G2", "B")
_PATTERN_POS = {  # (row, col) of each colour inside the 2x2 CFA cell
    "RGGB": {"R": (0, 0), "G1": (0, 1), "G2": (1, 0), "B": (1, 1)},
    "BGGR": {"B": (0, 0), "G1": (0, 1), "G2": (1, 0), "R": (1, 1)},
    "GRBG": {"G1": (0, 0), "R": (0, 1), "B": (1, 0), "G2": (1, 1)},
    "GBRG": {"G1": (0, 0), "B": (0, 1), "R": (1, 0), "G2": (1, 1)},
}


def effective_pattern(pattern: str, xoff: int = 0, yoff: int = 0) -> str:
    p = pattern.upper()
    if p not in _PATTERN_POS:
        raise ValueError(f"unsupported Bayer pattern {pattern}")
    cells = [p[0], p[1], p[2], p[3]]
    if yoff % 2:
        cells = [cells[2], cells[3], cells[0], cells[1]]
    if xoff % 2:
        cells = [cells[1], cells[0], cells[3], cells[2]]
    return "".join(cells)


def split_quad(mosaic: np.ndarray, pattern: str = "RGGB") -> np.ndarray:
    """(H,W) CFA mosaic -> (4,H/2,W/2) planes ordered R,G1,G2,B.
    If input is already 3D (C,H,W), adaptively convert/resize to 4 channels for the pipeline.
    """
    if mosaic.ndim == 3:
        # Pre-demosaiced 3-channel input (e.g. RGB) -> map to (4, H/2, W/2) by dividing spatial resolution or direct downsampling
        c, h, w = mosaic.shape
        h2, w2 = h // 2, w // 2
        from scipy.ndimage import zoom
        # Resize to half-resolution channels to keep scale and memory footprints matching quad-planes
        downsampled = np.stack([zoom(mosaic[i], 0.5, order=1) for i in range(min(c, 3))]).astype(np.float32, copy=False)
        if c == 3:
            # R, G, B -> Map to R, G1, G2, B by duplicating the Green channel
            return np.stack([downsampled[0], downsampled[1], downsampled[1], downsampled[2]])
        elif c == 4:
            return downsampled
        else:
            # Pad/slice to 4 channels
            res = np.zeros((4, h2, w2), np.float32)
            res[:min(c, 4)] = downsampled[:min(c, 4)]
            return res

    pos = _PATTERN_POS[pattern]
    return np.stack([mosaic[pos[c][0]::2, pos[c][1]::2] for c in CH]).astype(np.float32, copy=False)


def merge_quad(q: np.ndarray, pattern: str = "RGGB") -> np.ndarray:
    pos = _PATTERN_POS[pattern]
    h, w = q.shape[1:]
    m = np.zeros((h * 2, w * 2), np.float32)
    for i, c in enumerate(CH):
        m[pos[c][0]::2, pos[c][1]::2] = q[i]
    return m


def read_fits(path: str):
    from astropy.io import fits
    with fits.open(path, memmap=False) as h:
        data = h[0].data
        hdr = {k: h[0].header[k] for k in h[0].header if k not in ("COMMENT", "HISTORY", "")}
    return data, hdr


def to_unit(data: np.ndarray) -> np.ndarray:
    """Return float32 scaled like Siril masters: 16-bit ADU / 65535 (0..1)."""
    if np.issubdtype(data.dtype, np.integer):
        scale = 65535.0 if data.dtype.itemsize >= 2 else 255.0
        return data.astype(np.float32) / scale
    d = data.astype(np.float32)
    if np.nanmax(d) > 1.5:
        d = d / 65535.0
    return d


def read_light(path: str, allow_rgb: bool = False):
    """Read a light frame. The trained model expects a raw 2-D Bayer mosaic; display-referred 3-D (RGB) data is
    rejected unless the caller opts in explicitly with allow_rgb=True (it is NOT calibrated like raw data)."""
    data, hdr = read_fits(path)
    if data is None or data.ndim != 2 and not (allow_rgb and data.ndim == 3):
        shape = None if data is None else data.shape
        raise ValueError(f"{os.path.basename(path)}: expected a 2-D Bayer mosaic, got shape {shape}")
    return to_unit(data), hdr


def write_fits(path: str, data: np.ndarray, header: dict | None = None):
    from astropy.io import fits
    data = np.asarray(data)
    if data.dtype.kind == 'f':
        data = data.astype(np.float32)
    hdu = fits.PrimaryHDU(data)
    for k, v in (header or {}).items():
        try:
            hdu.header[str(k)[:8]] = v
        except Exception:
            pass
    tmp = path + ".tmp"
    hdu.writeto(tmp, overwrite=True)
    os.replace(tmp, path)


def atomic_savez(path: str, **arrs):
    tmp = path + ".tmp.npz"
    np.savez(tmp, **arrs)
    os.replace(tmp, path)


def atomic_savez_c(path: str, **arrs):
    tmp = path + ".tmp.npz"
    np.savez_compressed(tmp, **arrs)
    os.replace(tmp, path)


def save_json(path: str, obj):
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f, indent=2, default=_jd)
    os.replace(tmp, path)


def _jd(o):
    if isinstance(o, (np.floating,)): return float(o)
    if isinstance(o, (np.integer,)): return int(o)
    if isinstance(o, np.ndarray): return o.tolist()
    return str(o)


def load_json(path: str, default=None):
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    return default


_LOG = {"path": None}


def set_log(path: str):
    _LOG["path"] = path


def log(*a):
    msg = f"[{time.strftime('%H:%M:%S')}] " + " ".join(str(x) for x in a)
    print(msg, flush=True)
    if _LOG["path"]:
        try:
            with open(_LOG["path"], "a") as f:
                f.write(msg + "\n")
        except Exception:
            pass


def pack_bool(a: np.ndarray) -> np.ndarray:
    return np.packbits(a.reshape(-1))


def unpack_bool(p: np.ndarray, shape) -> np.ndarray:
    n = int(np.prod(shape))
    return np.unpackbits(p)[:n].reshape(shape).astype(bool)


def report(cb, stage: str, fraction: float):
    """Optional progress hook: cb(stage, fraction_within_stage). Does nothing when cb is None (backward compatible)."""
    if cb is not None:
        cb(stage, float(min(max(fraction, 0.0), 1.0)))
