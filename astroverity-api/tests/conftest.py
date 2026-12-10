from __future__ import annotations

import importlib.util
import json
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "tests" / "support"), str(ROOT / "library_patch")]
if importlib.util.find_spec("torch") is None:
    import torch_stub

    torch_stub.install()

from fits_factory import write_fits  # noqa: E402

from av_api.config import Settings  # noqa: E402
from av_api.engines.fake import FakeEngine  # noqa: E402
from av_api.main import create_app  # noqa: E402

SHAPE = (64, 64)


def make_settings(tmp_path: Path, **over) -> Settings:
    base = dict(
        env="development",
        engine="fake",
        data_dir=tmp_path / "data",
        rate_jobs_per_min=10_000,
        rate_requests_per_min=100_000,
        retry_after_seconds=7,
        shutdown_grace_seconds=1.0,
        cleanup_interval_seconds=3600,
        max_megapixels=1.0,
    )
    base.update(over)
    return Settings(**base)


class Api:
    """Thin helper around TestClient."""

    def __init__(self, client: TestClient, tmp: Path, settings: Settings, engine: FakeEngine):
        self.c, self.tmp, self.s, self.engine = client, tmp, settings, engine
        self.ctx = client.app.state.ctx

    def fits(self, name="a.fits", **kw) -> Path:
        return write_fits(self.tmp / name, shape=kw.pop("shape", SHAPE), **kw)

    def submit(self, paths, mode="single", options=None, names=None, ctype="application/octet-stream"):
        files = [("files", ((names[i] if names else Path(p).name), Path(p).read_bytes(), ctype)) for i, p in enumerate(paths)]
        data = {"mode": mode}
        if options is not None:
            data["options"] = options if isinstance(options, str) else json.dumps(options)
        return self.c.post("/api/v1/jobs", files=files, data=data)

    def wait(self, job_id, timeout=30, until=("done", "failed")):
        end = time.time() + timeout
        while time.time() < end:
            j = self.c.get(f"/api/v1/jobs/{job_id}").json()
            if j["status"] in until:
                return j
            time.sleep(0.05)
        raise AssertionError(f"job did not finish: {j}")

    def run_ok(self, paths, **kw):
        r = self.submit(paths, **kw)
        assert r.status_code == 202, r.text
        return self.wait(r.json()["job_id"])


@pytest.fixture
def make_api(tmp_path):
    opened: list[TestClient] = []

    def factory(**over) -> Api:
        shape = over.pop("expected_shape", SHAPE)
        s = make_settings(tmp_path, **over)
        eng = FakeEngine(s, expected_shape=shape)
        app = create_app(s, eng)
        client = TestClient(app)
        client.__enter__()
        opened.append(client)
        deadline = time.time() + 10
        while not eng.ready and time.time() < deadline:
            time.sleep(0.02)
        assert eng.ready
        time.sleep(0.05)
        return Api(client, tmp_path, s, eng)

    yield factory
    for c in opened:
        c.__exit__(None, None, None)


@pytest.fixture
def api(make_api):
    return make_api()
