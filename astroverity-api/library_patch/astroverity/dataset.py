"""Discover FITS files inside zips or folders under the project root and stage them on fast local disk."""
from __future__ import annotations
import os, re, shutil, zipfile
from collections import defaultdict
import numpy as np
from .io_utils import log

EXT = (".fit", ".fits", ".fts")


def _is_fits(n): return n.lower().endswith(EXT)


def _natural(s):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", s)]


class DatasetIndex:
    def __init__(self, root: str, skip_dirs=("AstroVerity",)):
        self.root = root
        self.targets: dict[str, list] = defaultdict(list)   # name -> [(zip_or_None, path_or_member)]
        self.calib: dict[str, tuple] = {}
        self._scan(skip_dirs)

    def _register(self, container, member):
        parts = member.replace("\\", "/").split("/")
        if "__MACOSX" in parts or parts[-1].startswith("._"):
            return
        base = parts[-1]
        parent = parts[-2] if len(parts) > 1 else ""
        low = base.lower()
        if "calib" in parent.lower() or low.startswith("master_"):
            for k in ("bias", "dark", "flat"):
                if k in low:
                    self.calib[k] = (container, member)
            return
        if parent:
            self.targets[parent].append((container, member))

    def _scan(self, skip_dirs):
        for dp, dn, fn in os.walk(self.root):
            dn[:] = [d for d in dn if d not in skip_dirs]
            for f in fn:
                full = os.path.join(dp, f)
                if f.lower().endswith(".zip"):
                    try:
                        with zipfile.ZipFile(full) as z:
                            for m in z.namelist():
                                if _is_fits(m):
                                    self._register(full, m)
                    except zipfile.BadZipFile:
                        log("skipping unreadable zip:", full)
                elif _is_fits(f):
                    self._register(None, full)
        for t in self.targets:
            self.targets[t].sort(key=lambda e: _natural(os.path.basename(e[1])))

    def target_names(self):
        return sorted(t for t, v in self.targets.items() if len(v) >= 4)

    def stage(self, entry, dest_dir) -> str:
        """Copy one entry to local disk and return its path."""
        container, member = entry
        os.makedirs(dest_dir, exist_ok=True)
        dest = os.path.join(dest_dir, os.path.basename(member))
        if os.path.exists(dest) and os.path.getsize(dest) > 0:
            return dest
        tmp = dest + ".part"
        if container is None:
            shutil.copyfile(member, tmp)
        else:
            with zipfile.ZipFile(container) as z, z.open(member) as s, open(tmp, "wb") as d:
                shutil.copyfileobj(s, d, 1 << 22)
        os.replace(tmp, dest)
        return dest

    def stage_target(self, name, dest_root, max_frames=0):
        ents = self.targets[name]
        if max_frames and len(ents) > max_frames:
            idx = np.unique(np.linspace(0, len(ents) - 1, max_frames).round().astype(int))
            ents = [ents[i] for i in idx]
        return [self.stage(e, os.path.join(dest_root, name)) for e in ents]

    def summary(self):
        return {"targets": {t: len(v) for t, v in sorted(self.targets.items())}, "calibration": sorted(self.calib)}
