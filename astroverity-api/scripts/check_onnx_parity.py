"""Check the ONNX network against PyTorch on a held-out frame (or a synthetic tile) before enabling AV_USE_ONNX.

    python scripts/check_onnx_parity.py /project [frame.fits]

Reports the max abs difference of z_hat / logvar for one tile, and of the final cleaned image for a full frame.
"""
from __future__ import annotations

import sys

import numpy as np


def main() -> int:
    from astroverity.pipeline import AstroVerity

    from av_api.engines.onnx_path import build_tile_forward, parity_max_abs_diff

    proj = sys.argv[1]
    av = AstroVerity(proj, "cpu")
    fwd = build_tile_forward(__import__("pathlib").Path(proj) / "export" / "astroverity_512.onnx")
    if len(sys.argv) > 2:
        q, _ = av.calibrate(sys.argv[2])
        tile = q[:, :512, :512]
        full_t = av.den.denoise_quad(q, av.a, av.b, None)["x_hat"]
        full_o = av.den.denoise_quad(q, av.a, av.b, None, tile_forward=fwd)["x_hat"]
        print(f"full-frame max abs diff (linear units): {np.abs(full_t - full_o).max():.3e}")
    else:
        rng = np.random.default_rng(0)
        tile = (0.05 + 0.003 * rng.standard_normal((4, 512, 512))).astype(np.float32)
    print(f"tile max abs diff (stabilised domain): {parity_max_abs_diff(av, fwd, tile):.3e}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
