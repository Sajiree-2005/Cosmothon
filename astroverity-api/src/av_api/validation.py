"""Upload validation by content, not by extension. Pure Python + astropy header parsing: no pixel data is read."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from PIL import Image

from .errors import ApiError

# Decompression-bomb guard for any image Pillow might be asked to open (we never decode uploads, but keep it hard-set).
Image.MAX_IMAGE_PIXELS = 50_000_000

FITS_EXT = {".fit", ".fits", ".fts"}
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp", ".gif", ".heic", ".heif"}
PATTERNS = {"RGGB", "BGGR", "GRBG", "GBRG"}
_BITPIX_OK = {16, 32, -32, -64}

RGB_MESSAGE = (
    "{name} is a display-referred image (PNG/JPG/etc.). The AstroVerity model was trained on raw Bayer mosaics "
    "from a single camera and cannot process phone photos or exported images without producing misleading results. "
    "Upload the raw FITS frames (.fit/.fits/.fts) from the camera instead."
)

_IMAGE_MAGIC = (b"\x89PNG", b"\xff\xd8\xff", b"GIF8", b"II*\x00", b"MM\x00*", b"BM")


@dataclass(frozen=True)
class FitsInfo:
    width: int
    height: int
    bitpix: int
    pattern: str


def effective_pattern(pattern: str, xoff: int = 0, yoff: int = 0) -> str:
    """Same rule as astroverity.io_utils.effective_pattern (kept here so validation needs no torch)."""
    cells = list(pattern.upper())
    if yoff % 2:
        cells = [cells[2], cells[3], cells[0], cells[1]]
    if xoff % 2:
        cells = [cells[1], cells[0], cells[3], cells[2]]
    return "".join(cells)


def check_extension(filename: str | None) -> str:
    name = os.path.basename(filename or "")
    ext = Path(name).suffix.lower()
    if ext in FITS_EXT:
        return ext
    shown = _display(name)
    if ext in IMAGE_EXT:
        raise ApiError(415, RGB_MESSAGE.format(name=shown))
    raise ApiError(415, f"unsupported file type for {shown}: send raw FITS frames (.fit, .fits, .fts)")


def _display(name: str) -> str:
    clean = "".join(c for c in os.path.basename(name or "frame") if c.isprintable())[:80]
    return clean or "frame"


def _read_header_block(path: Path) -> tuple[dict[str, str], int]:
    """Return ({KEY: raw value text}, header_size_bytes). Reads only the primary header (max 100 blocks)."""
    cards: dict[str, str] = {}
    size = 0
    with path.open("rb") as fh:
        for _ in range(100):
            block = fh.read(2880)
            if len(block) < 2880:
                raise ValueError("header is truncated")
            size += 2880
            for i in range(0, 2880, 80):
                card = block[i : i + 80].decode("ascii", errors="replace")
                key = card[:8].strip()
                if key == "END":
                    return cards, size
                if card[8:10] == "= " and key not in cards:
                    cards[key] = card[10:].split("/", 1)[0].strip()
    raise ValueError("header has no END card")


def _int(cards: dict[str, str], key: str, default: int | None = None) -> int:
    try:
        return int(float(cards[key]))
    except (KeyError, ValueError):
        if default is not None:
            return default
        raise ValueError(f"missing or invalid {key}") from None


def inspect_fits(
    path: Path, display_name: str, *, max_megapixels: float, expected_shape: tuple[int, int] | None, profile_pattern: str | None
) -> FitsInfo:
    """Validate one uploaded file. Raises ApiError with a user-safe message."""
    shown = _display(display_name)
    with path.open("rb") as fh:
        head = fh.read(80)
    if any(head.startswith(m) for m in _IMAGE_MAGIC) or head[:4] == b"RIFF":
        raise ApiError(415, RGB_MESSAGE.format(name=shown))
    if not head.startswith(b"SIMPLE  ="):
        raise ApiError(400, f"{shown} is not a valid FITS file (the SIMPLE header is missing).")
    try:
        cards, hsize = _read_header_block(path)
        naxis = _int(cards, "NAXIS")
        bitpix = _int(cards, "BITPIX")
        if naxis != 2:
            raise ApiError(
                400,
                f"{shown}: expected a 2-D raw Bayer mosaic but the image has {naxis} axes. "
                "Colour (RGB) or cube FITS files are not supported by the raw model.",
            )
        w, h = _int(cards, "NAXIS1"), _int(cards, "NAXIS2")
    except ApiError:
        raise
    except ValueError:
        raise ApiError(400, f"{shown} has a corrupt or unreadable FITS header.") from None
    if bitpix not in _BITPIX_OK:
        raise ApiError(400, f"{shown}: unsupported pixel format (BITPIX={bitpix}).")
    if w < 8 or h < 8 or w % 2 or h % 2:
        raise ApiError(400, f"{shown}: image size {w}×{h} is not valid for a Bayer mosaic (needs even dimensions).")
    if w * h > max_megapixels * 1e6:
        raise ApiError(413, f"{shown}: {w * h / 1e6:.1f} MP exceeds the {max_megapixels:g} MP per-frame limit.")
    need = hsize + w * h * abs(bitpix) // 8
    if path.stat().st_size < need:
        raise ApiError(400, f"{shown} is truncated: the file is smaller than its header says.")
    pat = cards.get("BAYERPAT", "").strip("' ").upper()
    if pat not in PATTERNS:
        raise ApiError(
            400,
            f"{shown}: no recognised BAYERPAT (RGGB/BGGR/GRBG/GBRG) in the FITS header. The model "
            "needs raw, un-debayered camera frames.",
        )
    eff = effective_pattern(pat, _int(cards, "XBAYROFF", 0), _int(cards, "YBAYROFF", 0))
    if profile_pattern and eff != profile_pattern.upper():
        raise ApiError(400, f"{shown}: Bayer pattern {eff} does not match the camera profile ({profile_pattern}).")
    if expected_shape and (h, w) != tuple(expected_shape):
        eh, ew = expected_shape
        raise ApiError(
            400,
            f"{shown} is {w}×{h}; this model is calibrated for {ew}×{eh} frames from one camera "
            "(ZWO ASI533MC Pro) and cannot process other sizes.",
        )
    return FitsInfo(width=w, height=h, bitpix=bitpix, pattern=eff)
