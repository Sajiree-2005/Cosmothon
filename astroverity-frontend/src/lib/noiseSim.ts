import { gauss, mulberry32 } from './utils';

const W = 320, H = 200;
let base: Float32Array | null = null;
function scene() {
  if (base) return base;
  const rnd = mulberry32(5); base = new Float32Array(W * H).fill(0.08);
  for (let b = 0; b < 3; b++) { const cx = rnd() * W, cy = rnd() * H, s = 30 + rnd() * 40; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) base[y * W + x] += 0.1 * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s)); }
  for (let i = 0; i < 70; i++) { const cx = rnd() * W, cy = rnd() * H, f = Math.pow(10, -0.3 + rnd() * 1.4) * 0.5, sg = 1 + rnd() * 0.6; for (let y = Math.max(0, cy - 5 | 0); y < Math.min(H, cy + 6); y++) for (let x = Math.max(0, cx - 5 | 0); x < Math.min(W, cx + 6); x++) base[y * W + x] += f * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sg * sg)) / (2 * Math.PI * sg * sg) * 3; }
  return base;
}
/** Draw the sample sky averaged over k frames: noise shrinks by sqrt(k). */
export function drawStack(canvas: HTMLCanvasElement, k: number, noise = 0.09) {
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!, img = ctx.createImageData(W, H), b = scene(), rnd = mulberry32(99);
  const sd = noise / Math.sqrt(k);
  for (let i = 0; i < W * H; i++) {
    const v = b[i] + gauss(rnd) * sd * Math.sqrt(0.4 + b[i] * 4);
    const y = Math.max(0, Math.min(1, Math.asinh(30 * Math.max(0, v - 0.04)) / Math.asinh(30 * 0.9))) * 255;
    img.data[i * 4] = y; img.data[i * 4 + 1] = y * 0.97; img.data[i * 4 + 2] = Math.min(255, y * 1.08); img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
export function drawNoiseOnly(canvas: HTMLCanvasElement, flat: boolean) {
  canvas.width = 160; canvas.height = 120;
  const ctx = canvas.getContext('2d')!, img = ctx.createImageData(160, 120), rnd = mulberry32(3);
  for (let i = 0; i < 160 * 120; i++) {
    const y = flat ? 38 : Math.max(0, Math.min(255, 38 + gauss(rnd) * 22));
    img.data[i * 4] = y; img.data[i * 4 + 1] = y; img.data[i * 4 + 2] = y * 1.1; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
