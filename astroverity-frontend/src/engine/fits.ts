/** Minimal, dependency-free FITS reader (BITPIX 8/16/32/-32/-64, 2-D or 3-plane, Bayer superpixel preview). */
export type Header = Record<string, string | number | boolean>;
export interface FitsImage { width: number; height: number; planes: Float32Array[]; header: Header; bayer?: string }

const POS: Record<string, Record<string, [number, number]>> = {
  RGGB: { R: [0, 0], G1: [0, 1], G2: [1, 0], B: [1, 1] },
  BGGR: { B: [0, 0], G1: [0, 1], G2: [1, 0], R: [1, 1] },
  GRBG: { G1: [0, 0], R: [0, 1], B: [1, 0], G2: [1, 1] },
  GBRG: { G1: [0, 0], B: [0, 1], R: [1, 0], G2: [1, 1] },
};

export function parseHeader(buf: ArrayBuffer): { header: Header; dataOffset: number } {
  const bytes = new Uint8Array(buf);
  const header: Header = {};
  let off = 0, done = false;
  const dec = new TextDecoder('ascii');
  while (!done && off + 80 <= bytes.length) {
    const card = dec.decode(bytes.subarray(off, off + 80));
    off += 80;
    const key = card.slice(0, 8).trim();
    if (key === 'END') { done = true; break; }
    if (card[8] !== '=' || !key) continue;
    let v = card.slice(10).trim();
    if (v.startsWith("'")) {
      const end = v.indexOf("'", 1);
      header[key] = v.slice(1, end < 0 ? undefined : end).trim();
    } else {
      const c = v.indexOf('/');
      if (c >= 0) v = v.slice(0, c).trim();
      if (v === 'T') header[key] = true;
      else if (v === 'F') header[key] = false;
      else { const n = Number(v); header[key] = Number.isNaN(n) ? v : n; }
    }
  }
  if (!done) throw new Error('Not a valid FITS file (no END card).');
  return { header, dataOffset: Math.ceil(off / 2880) * 2880 };
}

export function isFitsBuffer(buf: ArrayBuffer): boolean {
  return new TextDecoder('ascii').decode(new Uint8Array(buf, 0, Math.min(9, buf.byteLength))) === 'SIMPLE  =';
}

export function effectivePattern(p: string, xoff = 0, yoff = 0): string {
  let c = p.toUpperCase().split('');
  if (yoff % 2) c = [c[2], c[3], c[0], c[1]];
  if (xoff % 2) c = [c[1], c[0], c[3], c[2]];
  return c.join('');
}

export function parseFits(buf: ArrayBuffer): FitsImage {
  if (!isFitsBuffer(buf)) throw new Error('This file is not FITS.');
  const { header, dataOffset } = parseHeader(buf);
  const bitpix = Number(header.BITPIX), naxis = Number(header.NAXIS);
  const w = Number(header.NAXIS1), h = Number(header.NAXIS2), c = naxis >= 3 ? Number(header.NAXIS3) : 1;
  if (!w || !h || naxis < 2) throw new Error('FITS file has no 2-D image in its primary header.');
  const bscale = Number(header.BSCALE ?? 1), bzero = Number(header.BZERO ?? 0);
  const n = w * h * c, bytesPer = Math.abs(bitpix) / 8;
  if (dataOffset + n * bytesPer > buf.byteLength) throw new Error('FITS file is truncated.');
  const dv = new DataView(buf, dataOffset, n * bytesPer);
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v: number;
    switch (bitpix) {
      case 8: v = dv.getUint8(i); break;
      case 16: v = dv.getInt16(i * 2, false); break;
      case 32: v = dv.getInt32(i * 4, false); break;
      case -32: v = dv.getFloat32(i * 4, false); break;
      case -64: v = dv.getFloat64(i * 8, false); break;
      default: throw new Error(`Unsupported FITS BITPIX ${bitpix}.`);
    }
    v = v * bscale + bzero;
    raw[i] = Number.isFinite(v) ? v : 0;
  }
  const flip = String(header.ROWORDER ?? '').toUpperCase() !== 'TOP-DOWN';
  const plane = (src: Float32Array, off: number, ww: number, hh: number) => {
    const out = new Float32Array(ww * hh);
    for (let y = 0; y < hh; y++) {
      const sy = flip ? hh - 1 - y : y;
      out.set(src.subarray(off + sy * ww, off + sy * ww + ww), y * ww);
    }
    return out;
  };
  let planes: Float32Array[]; let W = w, H = h; let bayer: string | undefined;
  if (c >= 3) planes = [0, 1, 2].map((k) => plane(raw, k * w * h, w, h));
  else {
    const mono = plane(raw, 0, w, h);
    const pat = typeof header.BAYERPAT === 'string' ? header.BAYERPAT.toUpperCase() : '';
    if (POS[pat] && w % 2 === 0 && h % 2 === 0) {
      bayer = effectivePattern(pat, Number(header.XBAYROFF ?? 0), Number(header.YBAYROFF ?? 0));
      const p = POS[bayer]; W = w / 2; H = h / 2;
      const R = new Float32Array(W * H), G = new Float32Array(W * H), B = new Float32Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const at = (rc: [number, number]) => mono[(2 * y + rc[0]) * w + 2 * x + rc[1]];
        const o = y * W + x;
        R[o] = at(p.R); G[o] = 0.5 * (at(p.G1) + at(p.G2)); B[o] = at(p.B);
      }
      planes = [R, G, B];
    } else planes = [mono, mono, mono];
  }
  return { width: W, height: H, planes, header, bayer };
}

/** Robust 0..1 normalisation of linear data (black = 0.1 percentile, white = 99.99 percentile). */
export function normalizeLinear(planes: Float32Array[]): Float32Array[] {
  const n = planes[0].length, step = Math.max(1, Math.floor(n / 150000));
  const s: number[] = [];
  for (const p of planes) for (let i = 0; i < n; i += step) s.push(p[i]);
  s.sort((a, b) => a - b);
  const lo = s[Math.floor(s.length * 0.001)], hi = s[Math.min(s.length - 1, Math.floor(s.length * 0.9999))];
  const span = Math.max(hi - lo, 1e-9);
  const cache = new Map<Float32Array, Float32Array>();
  return planes.map((p) => {
    if (!cache.has(p)) { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = (p[i] - lo) / span; cache.set(p, o); }
    return cache.get(p)!;
  });
}
