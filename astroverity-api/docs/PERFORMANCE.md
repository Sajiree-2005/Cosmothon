# Performance

**Status: not measured yet.** The trained weights, calibration masters and real camera frames were not available when
this service was written, so no timing or memory number for the real model exists, and none is quoted here.

## How to fill this in (10 minutes per device)

```bash
python scripts/benchmark.py /project /path/to/real/frames --stack 12 --device cpu
python scripts/benchmark.py /project /path/to/real/frames --stack 12 --device cuda
```

| Device | 1 frame (s) | 12-frame stack (s) | Peak RAM (GB) |
|---|---|---|---|
| CPU (specify model, cores) | _to measure_ | _to measure_ | _to measure_ |
| GPU (specify model) | _to measure_ | _to measure_ | _to measure_ |

## What is known

* Admission control uses an estimate of about 16 bytes per pixel per frame plus about 48 bytes per pixel of working
  arrays plus 0.5 GiB. It gives about 6.3 GiB for 40 frames at 3008x3008, matching the brief's "about 6 GB". Compare it
  with the measured peak RAM above and adjust `estimate_job_bytes` in `src/av_api/jobs.py` if they differ.
* Per-job logs include `stage_seconds`, `peak_rss_mb` and `gpu_mem_mb`, so production numbers accumulate in the logs and
  in `/metrics/prom` (`astroverity_job_duration_seconds`, `astroverity_stage_duration_seconds`).
* The synthetic-data suite (256x256 mosaics, stand-in network) runs a 12-frame stack through the real library code in
  a few seconds on one CPU core. That says nothing about 3008x3008 frames with the real network.
