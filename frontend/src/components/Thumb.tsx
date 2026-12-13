import { useEffect, useState } from 'react';
import { loadImage } from '@/engine/imageIO';
import { lum, autoStretch } from '@/engine/cpu';

export function useThumb(file: File) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let dead = false, u: string | undefined;
    (async () => {
      try {
        const im = await loadImage(file, 200), { black: lo, white: hi, beta } = autoStretch(lum(im.planes)), nrm = Math.asinh(beta);
        const c = document.createElement('canvas'); c.width = im.w; c.height = im.h; const ctx = c.getContext('2d')!, d = ctx.createImageData(im.w, im.h);
        for (let i = 0; i < im.w * im.h; i++) for (let k = 0; k < 3; k++) { const v = im.linear ? Math.asinh(beta * Math.max(0, (im.planes[k][i] - lo) / (hi - lo))) / nrm : im.planes[k][i]; d.data[i * 4 + k] = Math.min(255, v * 255); d.data[i * 4 + 3] = 255; }
        ctx.putImageData(d, 0, 0); const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.8));
        if (!dead && b) { u = URL.createObjectURL(b); setUrl(u); }
      } catch { /* optional */ }
    })();
    return () => { dead = true; if (u) URL.revokeObjectURL(u); };
  }, [file]);
  return url;
}
