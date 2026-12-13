"""Job engine tests: bounded queue, cancellation, restart, TTL cleanup, graceful shutdown, load."""

from __future__ import annotations

import os
import threading
import time

from av_api.config import Settings
from av_api.db import JobStore
from av_api.jobs import GiB, MemoryBudget, estimate_job_bytes, max_frames_for


def test_queue_is_bounded_and_returns_503_with_retry_after(make_api):
    a = make_api(workers=1, queue_max=1, fake_delay_seconds=0.4)
    f = a.fits()
    first = a.submit([f])
    assert first.status_code == 202
    time.sleep(0.5)  # worker has picked it up
    second = a.submit([f])
    assert second.status_code == 202  # fills the single queue slot
    third = a.submit([f])
    assert third.status_code == 503 and third.headers["retry-after"] == "7"
    assert "queue is full" in third.json()["detail"]
    a.wait(first.json()["job_id"], timeout=60)
    a.wait(second.json()["job_id"], timeout=60)


def test_cancel_running_job_stops_and_cleans_up(make_api):
    a = make_api(workers=1, fake_delay_seconds=0.3)
    jid = a.submit([a.fits()]).json()["job_id"]
    a.wait(jid, until=("running",))
    assert a.c.delete(f"/api/v1/jobs/{jid}").status_code == 204
    assert a.c.get(f"/api/v1/jobs/{jid}").status_code == 404
    deadline = time.time() + 10
    while (a.s.jobs_dir / jid).exists() and time.time() < deadline:
        time.sleep(0.05)
    assert not (a.s.jobs_dir / jid).exists()
    assert not a.ctx.mgr.running
    # the worker is free again
    assert a.run_ok([a.fits("next.fits")])["status"] == "done"


def test_cancel_queued_job(make_api):
    a = make_api(workers=1, queue_max=3, fake_delay_seconds=0.3)
    f = a.fits()
    a.submit([f])
    time.sleep(0.4)
    queued = a.submit([f]).json()["job_id"]
    assert a.c.delete(f"/api/v1/jobs/{queued}").status_code == 204
    assert a.c.get(f"/api/v1/jobs/{queued}").status_code == 404
    time.sleep(2)
    assert not (a.s.jobs_dir / queued).exists()


def test_restart_marks_in_flight_jobs_failed_interrupted(make_api, tmp_path):
    s = Settings(env="development", engine="fake", data_dir=tmp_path / "data")
    s.jobs_dir.mkdir(parents=True)
    store = JobStore(s.db_path)
    now = time.time()
    for jid, status in (("a" * 32, "running"), ("b" * 32, "queued"), ("c" * 32, "done")):
        store.insert(
            job_id=jid,
            status=status,
            stage="denoise",
            progress=0.5,
            stages=[],
            mode="single",
            n_files=1,
            input_bytes=1,
            expires=now + 100,
        )
    store.close()
    a = make_api()  # same data dir -> a "restart"
    for jid in ("a" * 32, "b" * 32):
        j = a.c.get(f"/api/v1/jobs/{jid}").json()
        assert j["status"] == "failed" and j["error"] == "interrupted by restart"
    assert a.c.get(f"/api/v1/jobs/{'c' * 32}").json()["status"] == "done"


def test_ttl_cleanup_leaves_no_files(make_api):
    a = make_api(job_ttl_seconds=1)
    ids = [a.run_ok([a.fits(f"t{i}.fits", seed=i)])["job_id"] for i in range(3)]
    orphan = a.s.jobs_dir / ("d" * 32)
    orphan.mkdir()
    (orphan / "x.bin").write_bytes(b"1")
    old = time.time() - 3600
    os.utime(orphan, (old, old))
    time.sleep(1.2)
    removed = a.ctx.mgr.sweep()
    assert removed == 4
    assert list(a.s.jobs_dir.iterdir()) == []
    for jid in ids:
        assert a.c.get(f"/api/v1/jobs/{jid}").status_code == 404


def test_inputs_are_deleted_after_processing(api):
    job = api.run_ok([api.fits()])
    assert not (api.s.jobs_dir / job["job_id"] / "in").exists()


def test_memory_budget_blocks_then_releases():
    b = MemoryBudget(10)
    assert b.acquire(8, lambda: False)
    got = []
    t = threading.Thread(target=lambda: got.append(b.acquire(5, lambda: False)))
    t.start()
    time.sleep(0.3)
    assert not got and b.used == 8
    b.release(8)
    t.join(2)
    assert got == [True] and b.used == 5


def test_memory_estimate_matches_brief():
    gb = estimate_job_bytes("stack", 40, 3008, 3008) / GiB
    assert 5.5 < gb < 7.5  # "about 6 GB" for 40 frames at 3008x3008
    k = max_frames_for(3008, 3008, 8 * GiB)
    assert 40 <= k < 60 and estimate_job_bytes("stack", k, 3008, 3008) <= 8 * GiB


def test_graceful_shutdown_fails_running_job_cleanly(make_api):
    a = make_api(workers=1, fake_delay_seconds=0.4, shutdown_grace_seconds=0.2)
    f = a.fits()
    running = a.submit([f]).json()["job_id"]
    a.wait(running, until=("running",))
    queued = a.submit([f]).json()["job_id"]
    a.ctx.mgr.stop()
    for jid in (running, queued):
        row = a.ctx.store.get(jid)
        assert row["status"] == "failed" and row["error"].startswith("interrupted"), row
    assert a.submit([f]).status_code == 503


def test_load_20_concurrent_submissions(make_api):
    a = make_api(workers=2, queue_max=4, fake_delay_seconds=0.05, job_ttl_seconds=1)
    payload = a.fits().read_bytes()
    results: list[tuple[int, str | None]] = []
    peak_queue, peak_mem, stop = [0], [0], threading.Event()

    def sampler():
        while not stop.is_set():
            peak_queue[0] = max(peak_queue[0], a.ctx.mgr.q.qsize())
            peak_mem[0] = max(peak_mem[0], a.ctx.mgr.budget.used)
            time.sleep(0.005)

    def submit():
        r = a.c.post("/api/v1/jobs", files=[("files", ("a.fits", payload))])
        results.append((r.status_code, r.json().get("job_id")))

    th = threading.Thread(target=sampler)
    th.start()
    workers = [threading.Thread(target=submit) for _ in range(20)]
    [w.start() for w in workers]
    [w.join() for w in workers]
    codes = [c for c, _ in results]
    assert set(codes) <= {202, 503}, codes  # never a 500
    assert codes.count(202) >= 3 and codes.count(503) >= 1
    for _, jid in results:
        if jid:
            assert a.wait(jid, timeout=60)["status"] == "done"
    stop.set()
    th.join()
    assert peak_queue[0] <= 4
    assert peak_mem[0] <= a.ctx.mgr.budget.total
    time.sleep(1.2)
    a.ctx.mgr.sweep()
    assert list(a.s.jobs_dir.iterdir()) == []
