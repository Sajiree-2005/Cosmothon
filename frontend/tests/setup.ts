import '@testing-library/jest-dom/vitest';
if (typeof window !== 'undefined') {
  class IO { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
  (globalThis as any).IntersectionObserver = IO; (globalThis as any).ResizeObserver = IO;
  if (!window.matchMedia) (window as any).matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false });
  (window as any).scrollTo = () => {};
}
