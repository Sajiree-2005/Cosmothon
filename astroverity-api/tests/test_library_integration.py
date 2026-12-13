"""Runs the REAL astroverity library code (calibration, registration, stacking, noise fit, background, outputs) through
the real engine adapter and the API. Only the neural network is replaced by a deterministic stand-in, because trained
weights are not part of the repository. Replace `FakeDenoiser` with the real model to get the full golden test."""

from __future__ import annotations

import io
import json
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from fits_factory import star_field, write_fits
from PIL import Image

from av_api.config import Settings
from av_api.main import create_app

pytestmark = pytest.mark.slow
H = W = 256
PROFILE = {
    "a": [2.0e-4, 2.0e-4, 2.0e-4, 2.1e-4],
    "b": [1e-12] * 4,
    "pattern": "RGGB",
    "calibration_flags": {"use_dark": False, "use_flat": False},
    "n_targets": 25,
    "note": "test profile",
}


class FakeDenoiser:
    """Same call signature and tiling/progress behaviour as infer.Denoiser.denoise_quad, with a smoothing 'network'."""

    device = "cpu"

    def denoise_quad(self, q, a, b, mask=None, tile=512, overlap=48, progress=None, tile_forward=None):
        from scipy import ndimage as ndi

        for k in range(4):
            if progress:
                progress((k + 1) / 4)
        x = np.stack([ndi.gaussian_filter(p, 0.8) for p in q]).astype(np.float32)
        sz = np.full(q.shape, 0.3, np.float32)
        sz[:, :8, :8] = 1.5  # an "uncertain" corner
        return dict(x_hat=x, sigma_z=sz, z_hat=x, sigma_x=sz, z_in=q)


@pytest.fixture(scope="module")
def project(tmp_path_factory):
    root = tmp_path_factory.mktemp("project")
    (root / "export").mkdir()
    (root / "calib").mkdir()
    (root / "reports").mkdir()
    (root / "export" / "camera_profile.json").write_text(json.dumps(PROFILE))
    np.savez(
        root / "calib" / "calibration.npz",
        dark=np.full((H, W), 0.01, np.float32),
        flat_q=np.ones((4, H // 2, W // 2), np.float32),
        defects=np.zeros((0, 2), np.int32),
    )
    (root / "reports" / "summary.json").write_text(json.dumps({"psnr_ours_db": 30.0}))
    return root


@pytest.fixture(scope="module")
def library(project):
    import astroverity.pipeline as pl

    def init(self, project_dir, device=None, model_name="astroverity_model.pt"):
        import os

        from astroverity import io_utils as io

        prof = io.load_json(os.path.join(project_dir, "export", "camera_profile.json"), {})
        self.dir, self.profile, self.pattern, self.flags = project_dir, prof, prof["pattern"], prof["calibration_flags"]
        z = np.load(os.path.join(project_dir, "calib", "calibration.npz"))
        self.cal = {"dark": z["dark"], "flat_q": z["flat_q"], "defects": z["defects"]}
        self.den = FakeDenoiser()
        self.a, self.b = np.array(prof["a"], np.float32), np.array(prof["b"], np.float32)

    mp = pytest.MonkeyPatch()
    mp.setattr(pl.AstroVerity, "__init__", init)
    yield pl
    mp.undo()


@pytest.fixture
def real_api(library, project, tmp_path):
    s = Settings(
        env="production",
        engine="astroverity",
        project_dir=project,
        data_dir=tmp_path / "data",
        rate_jobs_per_min=10_000,
        rate_requests_per_min=100_000,
        max_megapixels=1.0,
        shutdown_grace_seconds=1,
    )
    app = create_app(s)
    with TestClient(app) as c:
        end = time.time() + 20
        while not c.get("/api/v1/health").json()["model_loaded"] and time.time() < end:
            time.sleep(0.05)
        yield c, tmp_path, s


def _frames(tmp: Path, n: int, trail_frame: int | None = None) -> list[Path]:
    out = []
    for i in range(n):
        shift = (0.0, 0.0) if i == 0 else (float((i * 7) % 5) - 2, float((i * 3) % 5) - 2)
        m = star_field((H, W), seed=0, shift=shift, n_stars=70, trail=(i == trail_frame))
        # per-frame noise realisation
        m = np.clip(m + np.random.default_rng(100 + i).normal(0, 0.002, m.shape), 0, 1).astype(np.float32)
        out.append(write_fits(tmp / f"light_{i:02d}.fits", m))
    return out


def _assert_four_pngs_match(c, job):
    """The frontend uploads all four PNGs as GPU textures: identical size, equal to the reported width/height."""
    res = job["result"]
    sizes = {
        k: Image.open(io.BytesIO(c.get(res[f"{k}_url"]).content)).size for k in ("before", "after", "provenance", "uncertainty")
    }
    assert set(sizes.values()) == {(res["width"], res["height"])}, sizes


def _run(c, files, mode, options=None):
    payload = [("files", (p.name, p.read_bytes(), "application/octet-stream")) for p in files]
    r = c.post("/api/v1/jobs", files=payload, data={"mode": mode, "options": json.dumps(options or {})})
    assert r.status_code == 202, r.text
    jid = r.json()["job_id"]
    end = time.time() + 240
    while time.time() < end:
        j = c.get(f"/api/v1/jobs/{jid}").json()
        if j["status"] in ("done", "failed"):
            return j
        time.sleep(0.2)
    raise AssertionError("timeout")


def test_health_reports_real_engine(real_api):
    c, _, _ = real_api
    h = c.get("/api/v1/health").json()
    assert h["engine"] == "astroverity" and h["model_loaded"] is True and h["device"] == "cpu"


def test_golden_single_frame_matches_direct_library_call(real_api, library, project):
    """API output == AstroVerity.denoise_frame called directly (same engine, same options)."""
    c, tmp, s = real_api
    frame = _frames(tmp, 1)[0]
    job = _run(c, [frame], "single", {"remove_trails": True, "flatten_background": True})
    assert job["status"] == "done", job
    api_after = np.asarray(Image.open(__import__("io").BytesIO(c.get(job["result"]["after_url"]).content)))

    av = library.AstroVerity(str(project))
    direct_dir = tmp / "direct"
    av.denoise_frame(str(tmp / "light_00.fits"), str(direct_dir), True, True, False)
    direct_after = np.asarray(Image.open(direct_dir / "light_00_after.png"))
    assert api_after.shape == direct_after.shape
    assert np.abs(api_after.astype(int) - direct_after.astype(int)).max() <= 1  # PNG quantisation only
    rep = job["result"]["report"]
    assert job["result"]["width"] == W // 2 and job["result"]["height"] == H // 2
    _assert_four_pngs_match(c, job)
    assert rep["a"] == pytest.approx(PROFILE["a"], rel=1e-5)  # profile values, not hard-coded
    assert rep["pixels_uncertain_pct"] > 0 and rep["pixels_measured_pct"] == 0.0
    assert any("no 'measured' class" in n for n in rep["notes"])
    assert any("dark and flat" in n for n in rep["notes"])  # profile flags are surfaced honestly
    assert job["result"]["background_url"] and c.get(job["result"]["background_url"]).status_code == 200


def test_stack_of_twelve_through_real_library(real_api):
    c, tmp, _ = real_api
    files = _frames(tmp, 12, trail_frame=3)
    job = _run(c, files, "stack")
    assert job["status"] == "done", job
    rep = job["result"]["report"]
    assert rep["mode"] == "stack" and rep["frames"] == 12
    _assert_four_pngs_match(c, job)
    assert 0 <= rep["reject_fraction_pct"] < 50 and "frames_with_trails_removed" in rep
    assert len(rep["a"]) == 4 and all(v > 0 for v in rep["a"])  # fitted noise model is reported
    st = {s["id"]: s["status"] for s in job["stages"]}
    assert st["align"] == "done" and st["noise"] == "done" and st["trails"] == "done"
    assert Image.open(
        __import__("io").BytesIO(c.get(job["result"]["fits_url"].replace("cleaned.fits", "before.png")).content)
    ).size == (W // 2, H // 2)


def test_blind_noise_and_option_notes(real_api):
    c, tmp, _ = real_api
    job = _run(c, _frames(tmp, 1), "single", {"blind_noise": True, "flatten_background": False})
    assert job["status"] == "done"
    assert any("blind" in n for n in job["result"]["report"]["notes"])
    assert job["result"]["background_url"] is None


def test_library_progress_hooks_and_cancellation(library, project, tmp_path):
    av = library.AstroVerity(str(project))
    frames = _frames(tmp_path, 3)
    seen: list[tuple[str, float]] = []
    av.denoise_frame(str(frames[0]), str(tmp_path / "o1"), progress=lambda s, f: seen.append((s, f)))
    stages = [s for s, _ in seen]
    assert stages[0] == "calibrate" and stages[-1] == "verify" and seen[-1][1] == 1.0
    assert {"calibrate", "noise", "trails", "denoise", "background", "verify"} <= set(stages)
    assert all(0.0 <= f <= 1.0 for _, f in seen)

    seen.clear()
    av.process_stack([str(p) for p in frames], str(tmp_path / "o2"), progress=lambda s, f: seen.append((s, f)))
    assert {"calibrate", "align", "noise", "trails", "denoise", "background", "verify"} <= {s for s, _ in seen}

    class Stop(Exception):
        pass

    def boom(stage, f):
        if stage == "denoise":
            raise Stop()

    with pytest.raises(Stop):  # callbacks can abort the run
        av.denoise_frame(str(frames[0]), str(tmp_path / "o3"), progress=boom)
    av.denoise_frame(str(frames[0]), str(tmp_path / "o4"))  # backward compatible: no callback


def test_library_rejects_rgb_data_by_default(library, tmp_path):
    from astropy.io import fits
    from astroverity import io_utils as io

    p = tmp_path / "rgb.fits"
    fits.PrimaryHDU(np.zeros((3, 64, 64), np.uint16)).writeto(p)
    with pytest.raises(ValueError, match="2-D Bayer"):
        io.read_light(str(p))
    assert io.read_light(str(p), allow_rgb=True)[0].shape == (3, 64, 64)  # explicit opt-in only
