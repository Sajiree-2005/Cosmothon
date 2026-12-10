# Library patch

Backward-compatible changes to `src/astroverity/` (a unified diff is in `progress_and_hardening.patch`, patched files in `astroverity/`):

* `progress(stage, fraction)` callback on `AstroVerity.denoise_frame` / `process_stack`, `register_all`, `build_stack` and
  `Denoiser.denoise_quad` (per tile). Stages: calibrate, align, noise, denoise, trails, background, verify. Omitting it changes nothing.
  A callback may raise to abort the run; the service uses that for cancellation.
* `Denoiser.denoise_quad(..., tile_forward=...)`: replaces only the per-tile network call (used by the optional ONNX path); GAT, sky shift, tiling and blending are shared.
* `<stem>_background.png` (removed glow) is written when background removal runs.
* `process_stack` reports `a`, `b`, `trail_pixels`, and frees per-frame copies before inference.
* `read_light` now rejects 3-D (RGB) FITS unless `allow_rgb=True`. The uploaded copy of the library silently accepted RGB
  data and resampled it into the raw model's four planes; the service must not do that (see README, "Phone photos").
* Neutral default `Config.root`; a stray walrus expression in `write_fits` tidied.

Apply: `cp -r library_patch/astroverity/* <project>/src/astroverity/` (or `patch -p0 -d <project>/src < progress_and_hardening.patch` after adjusting paths).
