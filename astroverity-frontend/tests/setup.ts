import '@testing-library/jest-dom/vitest';

if (typeof window !== 'undefined') {
  class IO { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
  (globalThis as any).IntersectionObserver = IO;
  (globalThis as any).ResizeObserver = IO;
  if (!window.matchMedia) (window as any).matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false });
  const ctx = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }), putImageData() {}, drawImage() {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
  HTMLCanvasElement.prototype.getContext = (() => ctx) as any;
  (window as any).scrollTo = () => {};
}
