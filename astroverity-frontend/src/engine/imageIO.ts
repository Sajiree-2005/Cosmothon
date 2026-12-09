import { parseFits, normalizeLinear, isFitsBuffer } from './fits';
import { downscale, type Planes } from './demoCore';

export interface LoadedImage { planes: Planes; w: number; h: number; linear: boolean; name: string; bayer?: string; header?: Record<string, string | number | boolean> }
export const ACCEPT = '.fits,.fit,.fts,.png,.jpg,.jpeg,.webp,.tif,.tiff,image/*';
export const isFitsName = (n: string) => /\.(fits?|fts)$/i.test(n);

export async function loadImage(file: File, maxSide = 1800): Promise<LoadedImage> {
  if (isFitsName(file.name)) {
    const buf = await file.arrayBuffer();
    if (!isFitsBuffer(buf)) throw new Error(`${file.name} does not look like a FITS file.`);
    const f = parseFits(buf);
    const norm = normalizeLinear(f.planes);
    const d = downscale(norm, f.width, f.height, maxSide);
    return { planes: d.planes, w: d.w, h: d.h, linear: true, name: file.name, bayer: f.bayer, header: f.header };
  }
  if (/\.tiff?$/i.test(file.name)) throw new Error('TIFF files need the live backend. In demo mode please use FITS, PNG or JPG.');
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new Error(`${file.name} could not be opened as an image.`); }
  const f = Math.max(1, Math.max(bmp.width, bmp.height) / maxSide);
  const w = Math.floor(bmp.width / f), h = Math.floor(bmp.height / f);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  const d = ctx.getImageData(0, 0, w, h).data;
  const planes = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)];
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) planes[k][i] = d[i * 4 + k] / 255;
  return { planes, w, h, linear: false, name: file.name };
}
