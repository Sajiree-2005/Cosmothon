"""Figures and the written results report."""
from __future__ import annotations
import os, json
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from .guard import stretch


def fig_before_after(npz_path, out_png, title=""):
    d = np.load(npz_path, allow_pickle=True)
    lo, hi = float(d["lo"]), float(d["hi"])
    h, w = d["ref"].shape
    c = min(h, w, 400); y0, x0 = (h - c) // 2, (w - c) // 2
    sl = (slice(y0, y0 + c), slice(x0, x0 + c))
    panels = [("Raw frame (calibrated)", d["raw"]), ("Gaussian blur", d["gauss"]), ("Non-local means", d["nlm"] if "nlm" in d.files else d["gauss"]),
              ("AstroVerity (1 frame)", d["ours"]), ("Independent reference\n(other frames)", d["ref"])]
    fig, ax = plt.subplots(2, 6, figsize=(24, 8.6), gridspec_kw=dict(height_ratios=[1, 1]))
    for i, (t, im) in enumerate(panels):
        ax[0, i].imshow(stretch(im, lo, hi), cmap="gray", origin="lower"); ax[0, i].set_title(t); ax[0, i].axis("off")
        zoom = (slice(y0 + c // 3, y0 + c // 3 + c // 4), slice(x0 + c // 3, x0 + c // 3 + c // 4))
        ax[1, i].imshow(stretch(im, lo, hi)[zoom], cmap="gray", origin="lower"); ax[1, i].axis("off")
    ex = d["excess"]
    ax[0, 5].imshow(ex, cmap="coolwarm", vmin=-6, vmax=6, origin="lower"); ax[0, 5].set_title("Hallucination map\n(ours - reference, sigma)"); ax[0, 5].axis("off")
    ax[1, 5].imshow(d["sigma"], cmap="magma", origin="lower", vmin=0, vmax=1); ax[1, 5].set_title("Model uncertainty (sigma)"); ax[1, 5].axis("off")
    fig.suptitle(title, fontsize=16); fig.tight_layout(); fig.savefig(out_png, dpi=110); plt.close(fig)


def fig_injection(allm, out_png):
    curves = [r["injection_recovery"]["curve"] for rows in allm.values() for r in rows if "injection_recovery" in r and "curve" in r["injection_recovery"]]
    if not curves: return
    snr = [c["snr"] for c in curves[0]]
    comp_r = np.mean([[c["completeness_raw"] for c in cv] for cv in curves], 0); comp_o = np.mean([[c["completeness_ours"] for c in cv] for cv in curves], 0)
    fr_r = np.mean([[c["flux_ratio_raw"] for c in cv] for cv in curves], 0); fr_o = np.mean([[c["flux_ratio_ours"] for c in cv] for cv in curves], 0)
    sc_r = np.mean([[c["flux_scatter_raw"] for c in cv] for cv in curves], 0); sc_o = np.mean([[c["flux_scatter_ours"] for c in cv] for cv in curves], 0)
    fig, ax = plt.subplots(1, 3, figsize=(16, 4.4))
    ax[0].semilogx(snr, comp_r, "o--", label="raw"); ax[0].semilogx(snr, comp_o, "o-", label="AstroVerity"); ax[0].set_title("Injected-star completeness"); ax[0].set_xlabel("injected S/N (raw aperture)"); ax[0].legend(); ax[0].grid(alpha=.3)
    ax[1].semilogx(snr, fr_r, "o--", label="raw"); ax[1].semilogx(snr, fr_o, "o-", label="AstroVerity"); ax[1].axhline(1, color="k", lw=.8); ax[1].set_title("Recovered / injected flux (photometric bias)"); ax[1].set_xlabel("injected S/N"); ax[1].grid(alpha=.3)
    ax[2].loglog(snr, sc_r, "o--", label="raw"); ax[2].loglog(snr, sc_o, "o-", label="AstroVerity"); ax[2].set_title("Flux scatter (lower = better)"); ax[2].set_xlabel("injected S/N"); ax[2].grid(alpha=.3)
    fig.tight_layout(); fig.savefig(out_png, dpi=110); plt.close(fig)


def fig_summary_bars(s, out_png):
    fig, ax = plt.subplots(1, 3, figsize=(16, 4.2))
    ax[0].bar(["raw", "Gaussian", "NLM", "AstroVerity"], [s["psnr_raw_db"], s["psnr_gauss_db"], s["psnr_nlm_db"], s["psnr_ours_db"]], color=["#888", "#aaa", "#7aa", "#2a6"])
    ax[0].set_title("PSNR vs independent reference (dB)"); ax[0].set_ylim(min(s["psnr_raw_db"], s["psnr_gauss_db"]) - 3, None)
    ax[1].bar(["raw", "AstroVerity"], [s["excess_structure_pct_sky_raw"], s["excess_structure_pct_sky_ours"]], color=["#888", "#2a6"]); ax[1].set_title("% of sky pixels with unsupported structure")
    ax[2].bar(["raw", "AstroVerity"], [s["photometry_scatter_pct_raw"], s["photometry_scatter_pct_ours"]], color=["#888", "#2a6"]); ax[2].set_title("Star flux scatter vs reference (%)")
    fig.tight_layout(); fig.savefig(out_png, dpi=110); plt.close(fig)


def write_markdown(summary, equiv, out_md, audit=None):
    L = ["# AstroVerity results (held-out targets, never seen in training)\n"]
    L.append("| metric | value |\n|---|---|")
    for k, v in summary.items():
        L.append(f"| {k} | {v:.4g} |")
    equiv = [e for e in (equiv or []) if np.isfinite(e.get('equivalent_frames', float('nan')))]
    if equiv:
        L.append(f"\nOne AI-cleaned 60 s frame is equivalent to about **{np.nanmean([e['equivalent_frames'] for e in equiv]):.1f}** classically stacked frames (noise-matched).")
    if audit: L.append("\n## Calibration audit\n```\n" + json.dumps(audit, indent=1) + "\n```")
    open(out_md, "w").write("\n".join(L))
