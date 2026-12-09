/** Writes a 3-plane float32 FITS (BITPIX -32), row order TOP-DOWN so no flipping is needed. */
export function writeFits(planes: Float32Array[], w: number, h: number, extra: Record<string, string | number> = {}): Blob {
  const cards: string[] = [];
  const card = (k: string, v: string | number | boolean, c = '') => {
    const val = typeof v === 'string' ? `'${v.replace(/'/g, "''").padEnd(8)}'` : typeof v === 'boolean' ? (v ? 'T' : 'F').padStart(20) : String(v).padStart(20);
    cards.push((k.padEnd(8) + '= ' + val.padEnd(21) + (c ? ' / ' + c : '')).padEnd(80).slice(0, 80));
  };
  card('SIMPLE', true); card('BITPIX', -32); card('NAXIS', 3); card('NAXIS1', w); card('NAXIS2', h); card('NAXIS3', planes.length);
  card('ROWORDER', 'TOP-DOWN'); card('CREATOR', 'AstroVerity', 'cleaned by AstroVerity'); card('BUNIT', 'normalised');
  for (const [k, v] of Object.entries(extra)) card(k.slice(0, 8).toUpperCase(), v);
  cards.push('END'.padEnd(80));
  const hdr = cards.join('');
  const hdrLen = Math.ceil(hdr.length / 2880) * 2880;
  const n = w * h * planes.length;
  const dataLen = Math.ceil((n * 4) / 2880) * 2880;
  const buf = new ArrayBuffer(hdrLen + dataLen);
  const u8 = new Uint8Array(buf);
  u8.fill(32, 0, hdrLen);
  for (let i = 0; i < hdr.length; i++) u8[i] = hdr.charCodeAt(i);
  const dv = new DataView(buf, hdrLen);
  let o = 0;
  for (const p of planes) for (let i = 0; i < w * h; i++, o += 4) dv.setFloat32(o, p[i], false);
  return new Blob([buf], { type: 'application/fits' });
}
