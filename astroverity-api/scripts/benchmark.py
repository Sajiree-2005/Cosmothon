"""Measure seconds and peak RAM for one frame and a stack, via the library directly.

    python scripts/benchmark.py /project /path/to/frames_dir [--stack 12] [--device cpu|cuda]

Run it once per device and paste the table into docs/PERFORMANCE.md. Peak RAM is the process high-water mark.
"""
from __future__ import annotations

import argparse
import glob
import resource
import tempfile
import time


def peak_gb() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024 / 1024


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("project")
    ap.add_argument("frames")
    ap.add_argument("--stack", type=int, default=12)
    ap.add_argument("--device", default=None)
    a = ap.parse_args()
    from astroverity.pipeline import AstroVerity

    files = sorted(glob.glob(f"{a.frames}/*.fit*"))[: a.stack]
    av = AstroVerity(a.project, a.device)
    print(f"device={av.den.device} frames_available={len(files)}")
    with tempfile.TemporaryDirectory() as out:
        t = time.time()
        av.denoise_frame(files[0], out)
        print(f"single frame: {time.time() - t:.1f} s, peak RAM {peak_gb():.2f} GB")
        t = time.time()
        av.process_stack(files, out)
        print(f"{len(files)}-frame stack: {time.time() - t:.1f} s, peak RAM {peak_gb():.2f} GB")


if __name__ == "__main__":
    main()
