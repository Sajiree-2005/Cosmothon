"""Failure tests: every bad input returns a clean {"detail": ...} error, never a crash or a leak."""

from __future__ import annotations

import pytest


def detail(r):
    assert r.headers["content-type"].startswith("application/json")
    return r.json()["detail"]


def test_bad_mode_options_and_counts(api):
    f = api.fits()
    assert api.submit([f], mode="video").status_code == 400
    assert api.submit([f], options="{not json").status_code == 400
    assert api.submit([f], options='{"remove_trails": "perhaps"}').status_code == 400
    assert api.submit([f], mode="stack").status_code == 400  # stack needs 2+
    assert api.c.post("/api/v1/jobs", data={"mode": "single"}).status_code == 400  # no files


def test_too_many_files(make_api):
    a = make_api(max_files=2)
    r = a.submit([a.fits(f"x{i}.fits") for i in range(3)], mode="stack")
    assert r.status_code == 400 and "between 1 and 2" in detail(r)


@pytest.mark.parametrize("name", ["a.png", "b.jpg", "c.jpeg", "d.webp", "e.tiff"])
def test_phone_photos_rejected_with_helpful_415(api, name):
    p = api.tmp / name
    p.write_bytes(b"\x89PNG\r\n\x1a\n" + b"0" * 100)
    r = api.submit([p])
    assert r.status_code == 415
    assert "raw" in detail(r).lower() and "FITS" in detail(r)


def test_unsupported_type_415(api):
    p = api.tmp / "notes.txt"
    p.write_text("hello")
    assert api.submit([p]).status_code == 415


def test_image_bytes_hidden_behind_fits_extension_415(api):
    p = api.tmp / "sneaky.fits"
    p.write_bytes(b"\xff\xd8\xff\xe0" + b"0" * 500)
    r = api.submit([p])
    assert r.status_code == 415 and "display-referred" in detail(r)


def test_not_fits_content_400(api):
    p = api.tmp / "fake.fits"
    p.write_text("this is not a FITS file at all" * 10)
    r = api.submit([p])
    assert r.status_code == 400 and "not a valid FITS" in detail(r)


def test_truncated_fits_400(api):
    good = api.fits("g.fits")
    t = api.tmp / "trunc.fits"
    t.write_bytes(good.read_bytes()[:3000])
    r = api.submit([t])
    assert r.status_code == 400 and "truncated" in detail(r)


def test_garbage_header_400(api):
    t = api.tmp / "bad.fits"
    t.write_bytes(b"SIMPLE  =                    T" + b" " * 2900)
    r = api.submit([t])
    assert r.status_code == 400


def test_wrong_dimensions_400(api):
    r = api.submit([api.fits("big.fits", shape=(96, 96))])
    assert r.status_code == 400 and "96×96" in detail(r) and "64×64" in detail(r)


def test_rgb_cube_fits_400(api):
    import numpy as np
    from astropy.io import fits

    p = api.tmp / "rgb.fits"
    fits.PrimaryHDU(np.zeros((3, 64, 64), np.uint16)).writeto(p)
    r = api.submit([p])
    assert r.status_code == 400 and "2-D" in detail(r)


def test_missing_or_wrong_bayer_pattern_400(api):
    assert api.submit([api.fits("n.fits", bayerpat=None)]).status_code == 400
    r = api.submit([api.fits("w.fits", bayerpat="BGGR")])
    assert r.status_code == 400 and "does not match" in detail(r)
    ok = api.submit([api.fits("o.fits", bayerpat="BGGR", extra={"XBAYROFF": 1, "YBAYROFF": 1})])
    assert ok.status_code == 202  # offsets make BGGR effectively RGGB


def test_stack_dimension_mismatch_400(make_api):
    a = make_api(expected_shape=None)
    r = a.submit([a.fits("a.fits", shape=(64, 64)), a.fits("b.fits", shape=(80, 80))], mode="stack")
    assert r.status_code == 400 and "identical dimensions" in detail(r)


def test_megapixel_cap_413(make_api):
    a = make_api(expected_shape=None, max_megapixels=0.001)
    r = a.submit([a.fits()])
    assert r.status_code == 413 and "MP" in detail(r)


def test_per_file_cap_413(make_api):
    a = make_api(max_file_mb=0)
    assert a.submit([a.fits()]).status_code == 413


def test_whole_request_cap_413_via_content_length(make_api):
    a = make_api(max_upload_mb=1)
    big = a.tmp / "big.fits"
    big.write_bytes(b"SIMPLE  =" + b"0" * (2 * 1024 * 1024))
    r = a.submit([big])
    assert r.status_code == 413 and "1 MB" in detail(r)


def test_memory_cap_413_with_actionable_message(make_api):
    a = make_api(max_job_memory_gb=0.50035)
    paths = [a.fits(f"s{i}.fits", seed=i) for i in range(4)]
    r = a.submit(paths, mode="stack")
    assert r.status_code == 413 and "Use at most" in detail(r)


def test_unknown_ids_and_traversal(api):
    assert api.c.get("/api/v1/jobs/" + "0" * 32).status_code == 404
    assert api.c.get("/api/v1/jobs/not-an-id").status_code == 404
    assert api.c.delete("/api/v1/jobs/" + "0" * 32).status_code == 404
    job = api.run_ok([api.fits()])
    jid = job["job_id"]
    for evil in ("..%2F..%2Fjobs.sqlite3", "%2e%2e/%2e%2e/etc/passwd", "../report.json", "stack_report.json", "frame_000.fits"):
        assert api.c.get(f"/api/v1/files/{jid}/{evil}").status_code == 404
    assert api.c.get("/api/v1/files/..%2F..%2F/before.png").status_code == 404


def test_engine_failure_is_sanitised(make_api):
    a = make_api()
    a.engine.fail_next = True
    job = a.run_ok([a.fits()])
    assert job["status"] == "failed" and "reference" in job["error"]
    assert "/secret" not in job["error"] and "model.pt" not in job["error"] and "Traceback" not in job["error"]


def test_unhandled_error_has_no_trace(api, monkeypatch):
    monkeypatch.setattr(api.ctx.store, "get", lambda _id: (_ for _ in ()).throw(RuntimeError("/etc/secret/leak")))
    from fastapi.testclient import TestClient

    quiet = TestClient(api.c.app, raise_server_exceptions=False)  # the server's 500 response, not the re-raised error
    r = quiet.get("/api/v1/jobs/" + "a" * 32)
    assert r.status_code == 500 and detail(r) == "Internal server error."
    assert "secret" not in r.text


def test_files_unavailable_until_done(make_api):
    a = make_api(fake_delay_seconds=0.3)
    jid = a.submit([a.fits()]).json()["job_id"]
    assert a.c.get(f"/api/v1/files/{jid}/after.png").status_code == 404
    a.wait(jid)


def test_memory_cap_when_even_two_frames_do_not_fit(make_api):
    a = make_api(max_job_memory_gb=0.4)
    r = a.submit([a.fits(f"s{i}.fits", seed=i) for i in range(2)], mode="stack")
    assert r.status_code == 413 and "cannot be processed" in detail(r)
