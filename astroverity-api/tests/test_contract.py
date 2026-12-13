"""Contract tests: shapes and status codes from the API specification."""

from __future__ import annotations

import io
import re

from PIL import Image

STAGE_IDS = ["upload", "calibrate", "align", "noise", "denoise", "trails", "background", "verify"]
JOB_KEYS = {"job_id", "status", "stage", "progress", "error", "stages"}
RESULT_KEYS = {
    "width",
    "height",
    "engine",
    "before_url",
    "after_url",
    "provenance_url",
    "uncertainty_url",
    "background_url",
    "fits_url",
    "report",
}


def test_health_shape(api):
    r = api.c.get("/api/v1/health")
    assert r.status_code == 200
    j = r.json()
    assert set(j) == {"status", "version", "engine", "model_loaded", "device"}
    assert j["model_loaded"] is True and j["status"] == "ok"


def test_single_job_full_flow(api):
    r = api.submit([api.fits()], options={"remove_trails": True, "flatten_background": True, "blind_noise": False})
    assert r.status_code == 202
    jid = r.json()["job_id"]
    assert re.fullmatch(r"[0-9a-f]{32}", jid)
    job = api.wait(jid)
    assert job["status"] == "done", job
    assert JOB_KEYS <= set(job) and job["error"] is None and job["progress"] == 1.0
    assert [s["id"] for s in job["stages"]] == STAGE_IDS
    status = {s["id"]: s["status"] for s in job["stages"]}
    assert status["align"] == "skipped" and status["upload"] == "done" and status["denoise"] == "done"
    res = job["result"]
    assert set(res) == RESULT_KEYS
    assert res["report"]["mode"] == "single_frame" and res["report"]["frames"] == 1
    for k in ("before_url", "after_url", "provenance_url", "uncertainty_url", "background_url", "fits_url"):
        assert res[k].startswith(f"/api/v1/files/{jid}/")
        f = api.c.get(res[k])
        assert f.status_code == 200 and f.headers["x-content-type-options"] == "nosniff"
        if res[k].endswith(".png"):
            assert Image.open(io.BytesIO(f.content)).size == (res["width"], res["height"])
    assert api.c.get(f"/api/v1/files/{jid}/report.json").json()["mode"] == "single_frame"


def test_options_skip_stages_and_background_url_null(api):
    job = api.run_ok([api.fits()], options={"remove_trails": False, "flatten_background": False})
    st = {s["id"]: s["status"] for s in job["stages"]}
    assert st["trails"] == "skipped" and st["background"] == "skipped"
    assert job["result"]["background_url"] is None


def test_stack_of_ten_frames(api):
    paths = [api.fits(f"f{i}.fits", seed=i) for i in range(10)]
    job = api.run_ok(paths, mode="stack")
    assert job["status"] == "done"
    rep = job["result"]["report"]
    assert rep["mode"] == "stack" and rep["frames"] == 10
    assert {s["id"]: s["status"] for s in job["stages"]}["align"] == "done"


def test_single_mode_extra_files_noted_not_silent(api):
    job = api.run_ok([api.fits("a.fits"), api.fits("b.fits", seed=2)], mode="single")
    assert any("only the first of 2" in n for n in job["result"]["report"]["notes"])


def test_report_never_invents_provenance_measured(api):
    rep = api.run_ok([api.fits()])["result"]["report"]
    assert rep["pixels_measured_pct"] == 0.0
    assert (
        abs(
            rep["pixels_measured_pct"]
            + rep["pixels_denoised_pct"]
            + rep["pixels_inpainted_pct"]
            + rep["pixels_uncertain_pct"]
            - 100
        )
        < 0.01
    )


def test_progress_is_monotonic_and_reaches_one(api, make_api):
    slow = make_api(fake_delay_seconds=0.08)
    r = slow.submit([slow.fits()])
    jid, seen = r.json()["job_id"], []
    while True:
        j = slow.c.get(f"/api/v1/jobs/{jid}").json()
        seen.append(j["progress"])
        if j["status"] in ("done", "failed"):
            break
    assert seen == sorted(seen) and seen[-1] == 1.0 and len(set(seen)) > 2


def test_delete_done_job_removes_files(api):
    job = api.run_ok([api.fits()])
    jid = job["job_id"]
    assert (api.s.jobs_dir / jid).exists()
    assert api.c.delete(f"/api/v1/jobs/{jid}").status_code == 204
    assert api.c.get(f"/api/v1/jobs/{jid}").status_code == 404
    assert not (api.s.jobs_dir / jid).exists()
    assert api.c.get(job["result"]["after_url"]).status_code == 404


def test_verification_metrics_endpoint(make_api, tmp_path):
    import json

    proj = tmp_path / "proj"
    (proj / "reports").mkdir(parents=True)
    (proj / "calib").mkdir()
    (proj / "reports" / "summary.json").write_text(json.dumps({"psnr_ours_db": 31.2, "ssim_ours": float("nan")}))
    (proj / "calib" / "calibration_report.json").write_text(json.dumps({"pattern": "RGGB"}))
    a = make_api(project_dir=proj)
    r = a.c.get("/api/v1/metrics")
    assert r.status_code == 200
    body = r.json()
    assert body["summary"] == {"psnr_ours_db": 31.2, "ssim_ours": None}  # NaN is reported as null, not invented
    assert body["calibration_report"] == {"pattern": "RGGB"}
    assert "metrics" not in body and "equivalent_frames" not in body  # missing files are omitted, never faked


def test_verification_metrics_404_without_reports(api):
    assert api.c.get("/api/v1/metrics").status_code == 404


def test_prometheus_endpoint(api):
    api.run_ok([api.fits()])
    text = api.c.get("/metrics/prom").text
    for name in (
        "astroverity_queue_depth",
        "astroverity_jobs_total",
        "astroverity_job_duration_seconds",
        "astroverity_job_failures_total",
        "astroverity_process_peak_rss_bytes",
        "astroverity_model_loaded 1.0",
    ):
        assert name in text


def test_trails_skipped_when_option_off_in_stack_mode_too(api):
    paths = [api.fits(f"k{i}.fits", seed=i) for i in range(3)]
    job = api.run_ok(paths, mode="stack", options={"remove_trails": False})
    st = {s["id"]: s["status"] for s in job["stages"]}
    assert st["trails"] == "skipped" and st["align"] == "done"


def test_health_status_stays_ok_while_loading(make_api):
    a = make_api()
    a.engine.ready = False  # model still warming up
    j = a.c.get("/api/v1/health").json()
    assert j["status"] == "ok" and j["model_loaded"] is False
    assert a.submit([a.fits()]).status_code == 503
