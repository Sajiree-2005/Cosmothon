"""Optional CPU path: the network runs in onnxruntime; GAT, sky shift, tiling and blending stay in infer.Denoiser.

Because both paths share Denoiser.denoise_quad (the ONNX session only replaces the per-tile network call), the
variance stabilisation, sky-level shift and blending are identical by construction. parity_max_abs_diff() checks the
network itself against PyTorch before the engine enables the path.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np


def build_tile_forward(onnx_path: Path):
    import onnxruntime as ort  # noqa: PLC0415 (optional dependency)

    so = ort.SessionOptions()
    so.intra_op_num_threads = 0
    sess = ort.InferenceSession(str(onnx_path), so, providers=["CPUExecutionProvider"])

    def forward(zt: np.ndarray, zm: np.ndarray, mt: np.ndarray):
        zh, lv = sess.run(
            ["z_hat", "logvar"],
            {
                "z": np.ascontiguousarray(zt, np.float32),
                "zmed": np.ascontiguousarray(zm, np.float32),
                "mask": np.ascontiguousarray(mt, np.float32),
            },
        )
        return zh[0], lv[0]

    return forward


def parity_max_abs_diff(av, onnx_forward, q_tile: np.ndarray) -> float:
    """Max |z_hat_onnx - z_hat_torch| over one 512x512 tile in the stabilised domain (the quantity the model outputs)."""
    from astroverity.noise import gat  # noqa: PLC0415

    z = gat(q_tile, av.a, av.b).astype(np.float32)[None]
    zm = np.median(z[0, :, ::4, ::4].reshape(4, -1), 1).astype(np.float32).reshape(1, 4, 1, 1)
    m = np.zeros((1, 1) + z.shape[-2:], np.float32)
    zt_t, lv_t = av.den._torch_tile(z, zm, m)
    zt_o, lv_o = onnx_forward(z, zm, m)
    return float(max(np.abs(zt_t - zt_o).max(), np.abs(lv_t - lv_o).max()))
