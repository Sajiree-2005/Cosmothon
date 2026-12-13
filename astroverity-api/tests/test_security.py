from __future__ import annotations

import pytest

from av_api.config import Settings


def test_api_key_required_but_health_and_files_public(make_api):
    a = make_api(api_key="s3cret")
    assert a.c.get("/api/v1/health").status_code == 200
    assert a.c.get("/api/v1/jobs/" + "0" * 32).status_code == 401
    assert a.c.get("/api/v1/jobs/" + "0" * 32, headers={"Authorization": "Bearer nope"}).status_code == 401
    assert a.c.get("/api/v1/jobs/" + "0" * 32, headers={"Authorization": "Bearer s3cret"}).status_code == 404
    assert a.c.get("/api/v1/jobs/" + "0" * 32, headers={"X-API-Key": "s3cret"}).status_code == 404
    assert a.c.get("/metrics/prom").status_code == 401
    assert a.c.get(f"/api/v1/files/{'0' * 32}/after.png").status_code == 404  # reachable without a key (capability URL)


def test_rate_limit_429_with_retry_after(make_api):
    a = make_api(rate_jobs_per_min=3)
    f = a.fits()
    codes = [a.submit([f]).status_code for _ in range(5)]
    assert all(c in (202, 503) for c in codes[:3])
    r = a.submit([f])
    assert r.status_code == 429 and int(r.headers["retry-after"]) >= 1


def test_cors_only_for_configured_origins(make_api):
    a = make_api(env="production", engine="fake", cors_origins=("https://app.example.org",))
    ok = a.c.options("/api/v1/jobs", headers={"Origin": "https://app.example.org", "Access-Control-Request-Method": "POST"})
    assert ok.headers.get("access-control-allow-origin") == "https://app.example.org"
    bad = a.c.options("/api/v1/jobs", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in bad.headers
    assert "access-control-allow-origin" not in a.c.get("/api/v1/health", headers={"Origin": "https://evil.example"}).headers


def test_wildcard_cors_refused_in_production():
    with pytest.raises(ValueError):
        Settings(
            env="production", engine="astroverity", project_dir=__import__("pathlib").Path("/p"), cors_origins=("*",)
        ).validate()
    Settings(env="development", engine="fake", cors_origins=("*",)).validate()


def test_fake_engine_refused_in_production():
    with pytest.raises(ValueError):
        Settings(env="production", engine="fake").validate()


def _post(a, xff):
    f = a.fits()
    return a.c.post("/api/v1/jobs", files=[("files", ("a.fits", f.read_bytes()))], headers={"X-Forwarded-For": xff})


def test_forwarded_for_trusted_only_behind_proxy(make_api):
    behind = make_api(rate_jobs_per_min=1, trust_proxy=True)
    assert _post(behind, "1.1.1.1").status_code == 202
    assert _post(behind, "2.2.2.2").status_code == 202  # different client as seen by our proxy
    assert _post(behind, "spoofed, 2.2.2.2").status_code == 429  # a spoofed left hop does not buy a new quota


def test_forwarded_for_ignored_when_not_trusted(make_api):
    direct = make_api(rate_jobs_per_min=1, trust_proxy=False)
    assert _post(direct, "1.1.1.1").status_code == 202
    assert _post(direct, "2.2.2.2").status_code == 429


def test_security_headers_present(api):
    h = api.c.get("/api/v1/health").headers
    assert h["x-content-type-options"] == "nosniff" and h["referrer-policy"] == "no-referrer"


def test_user_filename_never_used_on_disk(api):
    p = api.fits()
    r = api.submit([p], names=["../../etc/passwd.fits"])
    jid = r.json()["job_id"]
    job = api.wait(jid)
    assert job["status"] == "done"
    assert job["result"]["report"]["file"] == "passwd.fits"
    assert not (api.s.data_dir.parent / "etc").exists()


def test_defaults_and_frontend_cors_alias(monkeypatch):
    for k in ("AV_CORS_ORIGINS", "AV_CORS", "AV_MAX_UPLOAD_MB"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("AV_ENV", "development")
    monkeypatch.setenv("AV_ENGINE", "fake")
    assert Settings.from_env().max_upload_mb == 2048  # raw stacks are ~1.4 GB
    monkeypatch.setenv("AV_CORS", "https://site.example")
    assert Settings.from_env().cors_origins == ("https://site.example",)
