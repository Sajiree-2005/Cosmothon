import { FULLSCREEN_VS, program, uniforms } from './util';
import type { NoiseModel } from '@/engine/cpu';

export type Slot = 'A' | 'B' | 'C' | 'D';
export type ViewMode = 'compare' | 'trust' | 'unc' | 'single-A' | 'single-B' | 'prov' | 'unc-only';
interface Tex { tex: WebGLTexture; w: number; h: number; fmt: 'f32' | 'u8'; stretch: boolean; indexed: boolean }
const HDR = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n';

const GAT = HDR + `uniform sampler2D uSrc; uniform vec3 uA, uB; out vec4 o;
void main(){ vec3 x = texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0).rgb; vec3 arg = max(uA * x + .375 * uA * uA + uB, 1e-12); o = vec4(2. * sqrt(arg) / uA, 1.); }`;

const NLM = HDR + `uniform sampler2D uZ; uniform float uH; uniform int uR; uniform ivec2 uSize; out vec4 o;
vec3 F(ivec2 q){ return texelFetch(uZ, clamp(q, ivec2(0), uSize - 1), 0).rgb; }
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 P[9]; int k = 0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){ P[k++] = F(p + ivec2(i, j)); }
  float ws = 0., w2 = 0.; vec3 acc = vec3(0.);
  for (int dy = -5; dy <= 5; dy++){ if (abs(dy) > uR) continue;
    for (int dx = -5; dx <= 5; dx++){ if (abs(dx) > uR) continue;
      ivec2 q = p + ivec2(dx, dy); float d = 0.; k = 0;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){ vec3 e = P[k++] - F(q + ivec2(i, j)); d += dot(e, e); }
      d /= 27.;
      float w = exp(-max(d - 2., 0.) / (uH * uH));
      acc += w * F(q); ws += w; w2 += w * w;
    } }
  o = vec4(acc / ws, ws * ws / w2);
}`;

const IGAT = HDR + `uniform sampler2D uZ, uBg; uniform vec3 uA, uB, uBgMean; uniform ivec2 uBgSize; uniform vec2 uSize; uniform float uBgOn; out vec4 o;
vec3 B(ivec2 q){ return texelFetch(uBg, clamp(q, ivec2(0), uBgSize - 1), 0).rgb; }
void main(){
  vec3 z = texelFetch(uZ, ivec2(gl_FragCoord.xy), 0).rgb;
  vec3 x = uA * z * z * .25 - .375 * uA - uB / uA;
  if (uBgOn > .5){
    vec2 g = (gl_FragCoord.xy / uSize) * vec2(uBgSize) - .5; ivec2 i0 = ivec2(floor(g)); vec2 f = g - vec2(i0);
    vec3 bg = mix(mix(B(i0), B(i0 + ivec2(1, 0)), f.x), mix(B(i0 + ivec2(0, 1)), B(i0 + ivec2(1, 1)), f.x), f.y);
    x = x - (bg - uBgMean);
  }
  o = vec4(x, 1.);
}`;

const TRUST = HDR + `uniform sampler2D uSrc, uOut, uZ; uniform vec3 uA, uB; uniform float uSky;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 bx = texelFetch(uSrc, p, 0).rgb, ax = texelFetch(uOut, p, 0).rgb; float neff = texelFetch(uZ, p, 0).a;
  float lb = dot(bx, vec3(.333)), la = dot(ax, vec3(.333));
  float sg = sqrt(max(dot(uA, vec3(.333)) * max(la, 0.) + dot(uB, vec3(.333)), 1e-12));
  float change = abs(la - lb) / sg; float cls = 1.;
  if (neff < 2.5) cls = 0.; else if (neff < 8. && change > 2.2) cls = 3.;
  o0 = vec4(cls / 3., 0., 0., 1.); o1 = vec4(clamp(1. / sqrt(max(neff, 1.)), 0., 1.), 0., 0., 1.);
}`;

const DISPLAY = HDR + `uniform sampler2D uTA, uTB, uTC, uTD; uniform vec2 uRes, uImg, uCenter; uniform float uScale, uSplit, uMode, uOpacity, uBlack, uWhite, uBeta, uGrid, uCross;
uniform vec3 uOff; uniform vec2 uStr; uniform vec2 uIdx; uniform vec3 uBgCol, uLine; uniform vec2 uCrossAt; uniform float uFlip; out vec4 o;
vec3 stretchC(vec3 x, float on){ if (on < .5) return x; vec3 v = max((x - uOff - uBlack) / max(uWhite - uBlack, 1e-9), 0.); return asinh(uBeta * v) / asinh(uBeta); }
vec3 magma(float t){ t = clamp(t, 0., 1.); vec3 c0 = vec3(.0, .0, .02), c1 = vec3(.16, .07, .35), c2 = vec3(.4, .08, .43), c3 = vec3(.67, .16, .4), c4 = vec3(.92, .35, .26), c5 = vec3(.99, .66, .1), c6 = vec3(.99, 1., .64);
  float s = t * 6.; return s < 1. ? mix(c0, c1, s) : s < 2. ? mix(c1, c2, s - 1.) : s < 3. ? mix(c2, c3, s - 2.) : s < 4. ? mix(c3, c4, s - 3.) : s < 5. ? mix(c4, c5, s - 4.) : mix(c5, c6, s - 5.); }
vec3 provCol(float v){ float c = floor(v * 3. + .5); return c < .5 ? vec3(.3, .9, .5) : c < 1.5 ? vec3(.38, .6, 1.) : c < 2.5 ? vec3(1., .38, .32) : vec3(1., .85, .28); }
vec4 samp(sampler2D t, vec2 uv){ return texture(t, uv); }
void main(){
  vec2 fc = gl_FragCoord.xy; vec2 ip = uCenter + vec2(fc.x - uRes.x * .5, (uFlip > .5 ? fc.y - uRes.y * .5 : uRes.y * .5 - fc.y)) / uScale;
  vec2 uv = ip / uImg;
  vec3 col = uBgCol;
  float inside = step(0., uv.x) * step(uv.x, 1.) * step(0., uv.y) * step(uv.y, 1.);
  if (inside > .5){
    vec3 a = stretchC(samp(uTA, uv).rgb, uStr.x), b = stretchC(samp(uTB, uv).rgb, uStr.y);
    if (uMode < .5) col = fc.x < uSplit ? a : b;
    else if (uMode < 1.5){ col = b; vec4 c = samp(uTC, uv); vec3 pc = uIdx.x > .5 ? provCol(c.r) : c.rgb; col = mix(col, pc, uOpacity); }
    else if (uMode < 2.5){ col = b; vec4 d = samp(uTD, uv); vec3 uc = uIdx.y > .5 ? magma(d.r * 1.6) : d.rgb; col = mix(col, uc, uOpacity); }
    else if (uMode < 3.5) col = a; else if (uMode < 4.5) col = b;
    else if (uMode < 5.5){ vec4 c = samp(uTC, uv); col = uIdx.x > .5 ? provCol(c.r) : c.rgb; }
    else { vec4 d = samp(uTD, uv); col = uIdx.y > .5 ? magma(d.r * 1.6) : d.rgb; }
    if (uGrid > .5 && uScale > 7.){ vec2 f = fract(ip); float g = min(min(f.x, 1. - f.x), min(f.y, 1. - f.y)) * uScale; col = mix(col, vec3(1.), (1. - smoothstep(0., 1., g)) * .18); }
  } else {
    vec2 q = floor(fc / 14.); col = uBgCol + ((mod(q.x + q.y, 2.) < 1.) ? .012 : 0.);
  }
  float edge = (1. - smoothstep(0., 1.5, min(min(abs(uv.x * uImg.x), abs((uv.x - 1.) * uImg.x)), min(abs(uv.y * uImg.y), abs((uv.y - 1.) * uImg.y))) * uScale)) * inside; col = mix(col, uLine, edge * .0);
  if (uCross > .5){ vec2 d = abs(fc - uCrossAt); float c = (1. - smoothstep(0., 1.2, min(d.x, d.y))) * step(max(d.x, d.y), 14.) * step(5., max(d.x, d.y)); col = mix(col, vec3(1., .75, .3), c); }
  o = vec4(col, 1.);
}`;

export class Studio {
  canvas = document.createElement('canvas');
  gl!: WebGL2RenderingContext; supported = false; reason = ''; linearOK = false; maxTex = 4096;
  w = 0; h = 0; slots: Partial<Record<Slot, Tex>> = {};
  view = { scale: 1, cx: 0, cy: 0 };
  mode: ViewMode = 'compare'; split = .5; overlay = .62; stretch = { black: 0, white: 1, beta: 40, off: [0, 0, 0] as [number, number, number] }; grid = true; cross: [number, number] | null = null;
  onDraw?: () => void;
  private P: Record<string, { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }> = {};
  private vao!: WebGLVertexArrayObject; private near!: WebGLSampler; private lin!: WebGLSampler; private fbos = new Map<WebGLTexture, WebGLFramebuffer>();
  private tex: Record<string, Tex | undefined> = {}; private bgTex?: Tex; private raf = 0; private cssW = 1; private cssH = 1; private dpr = 1;

  constructor() {
    try {
      const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
      if (!gl) { this.reason = 'WebGL2 is not available in this browser.'; return; }
      if (!gl.getExtension('EXT_color_buffer_float')) { this.reason = 'This GPU cannot render to float textures (EXT_color_buffer_float).'; return; }
      this.linearOK = !!gl.getExtension('OES_texture_float_linear'); this.gl = gl; this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      const mk = (fs: string, names: string[]) => { const p = program(gl, FULLSCREEN_VS, fs); return { p, u: uniforms(gl, p, names) }; };
      this.P.gat = mk(GAT, ['uSrc', 'uA', 'uB']); this.P.nlm = mk(NLM, ['uZ', 'uH', 'uR', 'uSize']);
      this.P.igat = mk(IGAT, ['uZ', 'uBg', 'uA', 'uB', 'uBgMean', 'uBgSize', 'uSize', 'uBgOn']); this.P.trust = mk(TRUST, ['uSrc', 'uOut', 'uZ', 'uA', 'uB', 'uSky']);
      this.P.disp = mk(DISPLAY, ['uTA', 'uTB', 'uTC', 'uTD', 'uRes', 'uImg', 'uCenter', 'uScale', 'uSplit', 'uMode', 'uOpacity', 'uBlack', 'uWhite', 'uBeta', 'uGrid', 'uCross', 'uOff', 'uStr', 'uIdx', 'uBgCol', 'uLine', 'uCrossAt', 'uFlip']);
      this.vao = gl.createVertexArray()!;
      this.near = gl.createSampler()!; gl.samplerParameteri(this.near, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.samplerParameteri(this.near, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      this.lin = gl.createSampler()!; const f = this.linearOK ? gl.LINEAR : gl.NEAREST; gl.samplerParameteri(this.lin, gl.TEXTURE_MIN_FILTER, f); gl.samplerParameteri(this.lin, gl.TEXTURE_MAG_FILTER, f);
      for (const s of [this.near, this.lin]) { gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
      this.supported = true;
    } catch (e) { this.reason = e instanceof Error ? e.message : String(e); }
  }

  // ---------- textures ----------
  private mkTex(w: number, h: number, fmt: 'f32' | 'u8', data: ArrayBufferView | null, stretch = false, indexed = false): Tex {
    const gl = this.gl, tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (fmt === 'f32') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data as Float32Array | null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data as Uint8Array | null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { tex, w, h, fmt, stretch, indexed };
  }
  private drop(t?: Tex) { if (!t) return; const f = this.fbos.get(t.tex); if (f) { this.gl.deleteFramebuffer(f); this.fbos.delete(t.tex); } this.gl.deleteTexture(t.tex); }
  private fbo(t: Tex | Tex[]) {
    const gl = this.gl, ts = Array.isArray(t) ? t : [t], key = ts[0].tex;
    let f = this.fbos.get(key);
    if (!f) { f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f); ts.forEach((x, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x.tex, 0)); this.fbos.set(key, f); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.drawBuffers(ts.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); return f;
  }
  private bind(unit: number, t: Tex, sampler?: WebGLSampler, loc?: WebGLUniformLocation | null) {
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.bindSampler(unit, sampler ?? null); if (loc !== undefined) gl.uniform1i(loc, unit);
  }
  private pass(name: string, target: Tex | Tex[], w: number, h: number, setup: (u: Record<string, WebGLUniformLocation | null>) => void) {
    const gl = this.gl, P = this.P[name]; this.fbo(target); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.useProgram(P.p); gl.bindVertexArray(this.vao); setup(P.u); gl.drawArrays(gl.TRIANGLES, 0, 3);
    for (let i = 0; i < 6; i++) gl.bindSampler(i, null);
  }

  // ---------- processing ----------
  /** Upload linear planes as slot A and allocate working textures. */
  loadLinear(planes: Float32Array[], w: number, h: number, linear = true, raw?: Float32Array[]) {
    if (w > this.maxTex || h > this.maxTex) throw new Error(`Image ${w}×${h} exceeds this GPU's limit (${this.maxTex}).`);
    this.clearSlots(); const n = w * h, d = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { d[i * 4] = planes[0][i]; d[i * 4 + 1] = planes[1][i]; d[i * 4 + 2] = planes[2][i]; d[i * 4 + 3] = 1; }
    this.w = w; this.h = h; const src = this.mkTex(w, h, 'f32', d, linear);
    this.tex = { src, z: this.mkTex(w, h, 'f32', null), zhat: this.mkTex(w, h, 'f32', null), out: this.mkTex(w, h, 'f32', null, linear), prov: this.mkTex(w, h, 'u8', null, false, true), unc: this.mkTex(w, h, 'u8', null, false, true) };
    if (raw) { const rd = new Float32Array(n * 4); for (let i = 0; i < n; i++) { rd[i * 4] = raw[0][i]; rd[i * 4 + 1] = raw[1][i]; rd[i * 4 + 2] = raw[2][i]; rd[i * 4 + 3] = 1; } this.tex.raw = this.mkTex(w, h, 'f32', rd, linear); }
    this.slots = { A: src, B: src }; this.fit();
  }
  process(o: { noise: NoiseModel; strength: number; glow: { data: Float32Array; gx: number; gy: number; mean: [number, number, number] } | null }) {
    const gl = this.gl, t = this.tex, w = this.w, h = this.h; if (!t.src) throw new Error('No image loaded');
    const { a, b } = o.noise; const radius = w * h > 3_000_000 ? 3 : w * h > 1_500_000 ? 4 : 5;
    this.pass('gat', t.z!, w, h, (u) => { this.bind(0, t.src!, undefined, u.uSrc); gl.uniform3f(u.uA, a[0], a[1], a[2]); gl.uniform3f(u.uB, b[0], b[1], b[2]); });
    this.pass('nlm', t.zhat!, w, h, (u) => { this.bind(0, t.z!, undefined, u.uZ); gl.uniform1f(u.uH, Math.max(0.05, 0.7 * o.strength)); gl.uniform1i(u.uR, radius); gl.uniform2i(u.uSize, w, h); });
    this.drop(this.bgTex); this.bgTex = undefined; const gr = o.glow;
    this.bgTex = this.mkTex(gr ? gr.gx : 1, gr ? gr.gy : 1, 'f32', gr ? gr.data : new Float32Array([0, 0, 0, 1]));
    this.pass('igat', t.out!, w, h, (u) => { this.bind(0, t.zhat!, undefined, u.uZ); this.bind(1, this.bgTex!, undefined, u.uBg); gl.uniform3f(u.uA, a[0], a[1], a[2]); gl.uniform3f(u.uB, b[0], b[1], b[2]);
      const m = gr?.mean ?? [0, 0, 0]; gl.uniform3f(u.uBgMean, m[0], m[1], m[2]); gl.uniform2i(u.uBgSize, gr ? gr.gx : 1, gr ? gr.gy : 1); gl.uniform2f(u.uSize, w, h); gl.uniform1f(u.uBgOn, gr ? 1 : 0); });
    this.pass('trust', [t.prov!, t.unc!], w, h, (u) => { this.bind(0, t.src!, undefined, u.uSrc); this.bind(1, t.out!, undefined, u.uOut); this.bind(2, t.zhat!, undefined, u.uZ);
      gl.uniform3f(u.uA, a[0], a[1], a[2]); gl.uniform3f(u.uB, b[0], b[1], b[2]); gl.uniform1f(u.uSky, o.noise.sky); });
    this.slots = { A: t.raw ?? t.src, B: t.out, C: t.prov, D: t.unc }; this.draw();
  }
  /** Show 8-bit images (backend results or saved plates). */
  async setImages(img: Partial<Record<Slot, ImageBitmap>>) {
    this.clearSlots(); const gl = this.gl; let w = 0, h = 0;
    for (const [k, bmp] of Object.entries(img) as [Slot, ImageBitmap][]) {
      const t = this.mkTex(bmp.width, bmp.height, 'u8', null); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp); this.slots[k] = t; w = bmp.width; h = bmp.height;
    }
    if (!this.slots.B && this.slots.A) this.slots.B = this.slots.A;
    this.w = w; this.h = h; this.tex = {}; this.fit(); this.draw();
  }
  clearSlots() { for (const t of Object.values(this.tex)) this.drop(t); for (const k of ['A', 'B', 'C', 'D'] as Slot[]) { const t = this.slots[k]; if (t && !Object.values(this.tex).includes(t)) this.drop(t); } this.drop(this.bgTex); this.bgTex = undefined; this.tex = {}; this.slots = {}; }
  hasImage() { return !!this.slots.A; }

  // ---------- view ----------
  resize(cssW: number, cssH: number) {
    this.dpr = Math.min(devicePixelRatio || 1, 2); this.cssW = Math.max(1, cssW); this.cssH = Math.max(1, cssH);
    const W = Math.round(this.cssW * this.dpr), H = Math.round(this.cssH * this.dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    if (this.fitted) this.fit(); this.draw();
  }
  private fitted = false;
  fit() { if (!this.w) return; const pad = 0.94; this.view.scale = Math.min((this.canvas.width / this.w), (this.canvas.height / this.h)) * pad; this.view.cx = this.w / 2; this.view.cy = this.h / 2; this.fitted = true; }
  get zoom() { return this.view.scale / this.dpr; }
  zoomAt(factor: number, sx: number, sy: number) { // sx, sy in CSS px
    this.fitted = false; const px = sx * this.dpr, py = sy * this.dpr, v = this.view;
    const ix = v.cx + (px - this.canvas.width / 2) / v.scale, iy = v.cy + (py - this.canvas.height / 2) / v.scale;
    const fitS = Math.min(this.canvas.width / this.w, this.canvas.height / this.h) * 0.94;
    v.scale = Math.min(Math.max(v.scale * factor, fitS * 0.5), 80);
    v.cx = ix - (px - this.canvas.width / 2) / v.scale; v.cy = iy - (py - this.canvas.height / 2) / v.scale; this.draw();
  }
  panBy(dx: number, dy: number) { this.fitted = false; this.view.cx -= (dx * this.dpr) / this.view.scale; this.view.cy -= (dy * this.dpr) / this.view.scale; this.draw(); }
  toImage(sx: number, sy: number): [number, number] { const v = this.view; return [v.cx + (sx * this.dpr - this.canvas.width / 2) / v.scale, v.cy + (sy * this.dpr - this.canvas.height / 2) / v.scale]; }
  setStretch(p: Partial<typeof this.stretch>) { Object.assign(this.stretch, p); this.draw(); }

  // ---------- drawing ----------
  draw() { if (this.raf || !this.supported) return; this.raf = requestAnimationFrame(() => { this.raf = 0; this.drawNow(); }); }
  drawNow() { if (!this.supported) return; this.renderTo(null, this.canvas.width, this.canvas.height, this.view.scale, this.view.cx, this.view.cy, this.mode, this.split * this.canvas.width, false); this.onDraw?.(); }
  private renderTo(target: Tex | null, W: number, H: number, scale: number, cx: number, cy: number, mode: ViewMode, splitPx: number, flip: boolean) {
    const gl = this.gl; if (!this.slots.A && !this.slots.B) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.clearColor(.04, .045, .06, 1); gl.clear(gl.COLOR_BUFFER_BIT); return; }
    const S = this.slots; const A = S.A ?? S.B!, B = S.B ?? S.A!, C = S.C ?? B, D = S.D ?? B;
    const run = () => {
      const P = this.P.disp, u = P.u; gl.useProgram(P.p); gl.bindVertexArray(this.vao); gl.viewport(0, 0, W, H);
      const smp = scale > 3 ? this.near : this.lin;
      this.bind(0, A, smp, u.uTA); this.bind(1, B, smp, u.uTB); this.bind(2, C, smp, u.uTC); this.bind(3, D, smp, u.uTD);
      const m = { compare: 0, trust: 1, unc: 2, 'single-A': 3, 'single-B': 4, prov: 5, 'unc-only': 6 }[mode];
      gl.uniform2f(u.uRes, W, H); gl.uniform2f(u.uImg, this.w, this.h); gl.uniform2f(u.uCenter, cx, cy); gl.uniform1f(u.uScale, scale); gl.uniform1f(u.uSplit, splitPx); gl.uniform1f(u.uMode, m);
      gl.uniform1f(u.uOpacity, this.overlay); gl.uniform1f(u.uBlack, this.stretch.black); gl.uniform1f(u.uWhite, this.stretch.white); gl.uniform1f(u.uBeta, this.stretch.beta);
      gl.uniform3f(u.uOff, ...this.stretch.off); gl.uniform2f(u.uStr, A.stretch ? 1 : 0, B.stretch ? 1 : 0); gl.uniform2f(u.uIdx, C.indexed ? 1 : 0, D.indexed ? 1 : 0);
      gl.uniform1f(u.uGrid, this.grid ? 1 : 0); gl.uniform1f(u.uFlip, flip ? 1 : 0);
      const dark = document.documentElement.dataset.theme !== 'light'; gl.uniform3f(u.uBgCol, ...(dark ? [.043, .047, .063] : [.88, .86, .82]) as [number, number, number]); gl.uniform3f(u.uLine, 1, 1, 1);
      gl.uniform1f(u.uCross, this.cross ? 1 : 0); if (this.cross) gl.uniform2f(u.uCrossAt, this.cross[0] * this.dpr, this.canvas.height - this.cross[1] * this.dpr);
      gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3); for (let i = 0; i < 4; i++) gl.bindSampler(i, null);
    };
    if (target) { this.fbo(target); gl.drawBuffers([gl.COLOR_ATTACHMENT0]); run(); } else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); run(); }
  }

  // ---------- read back ----------
  private readTex(t: Tex, x: number, y: number, w: number, h: number): Float32Array | Uint8Array {
    const gl = this.gl; this.fbo(t); gl.readBuffer(gl.COLOR_ATTACHMENT0);
    if (t.fmt === 'f32') { const o = new Float32Array(w * h * 4); gl.readPixels(x, y, w, h, gl.RGBA, gl.FLOAT, o); return o; }
    const o = new Uint8Array(w * h * 4); gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, o); return o;
  }
  /** Values of each slot at image pixel (x, y) with y measured from the top. */
  probe(x: number, y: number) {
    const ix = Math.floor(x), iy = Math.floor(y); if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return null;
    const r: Partial<Record<Slot, number[]>> = {};
    for (const k of ['A', 'B', 'C', 'D'] as Slot[]) { const t = this.slots[k]; if (!t || (k === 'B' && this.slots.B === this.slots.A && k !== 'B')) continue; r[k] = Array.from(this.readTex(t, ix, iy, 1, 1)).slice(0, 4); }
    return { ...r, scaleHint: t_fmt(this.slots) };
  }
  readPlanes(slot: 'A' | 'B'): Float32Array[] {
    const t = this.slots[slot]; if (!t || t.fmt !== 'f32') throw new Error('Linear data not available for this plate.');
    const d = this.readTex(t, 0, 0, t.w, t.h) as Float32Array, n = t.w * t.h, p = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) { p[0][i] = d[i * 4]; p[1][i] = d[i * 4 + 1]; p[2][i] = d[i * 4 + 2]; }
    return p;
  }
  /** Class percentages and median uncertainty of the current GPU result. */
  stats() {
    const pv = this.slots.C, un = this.slots.D; if (!pv || !un || pv.fmt !== 'u8') return null;
    const a = this.readTex(pv, 0, 0, pv.w, pv.h) as Uint8Array, u = this.readTex(un, 0, 0, un.w, un.h) as Uint8Array, n = pv.w * pv.h, c = [0, 0, 0, 0], us: number[] = [];
    const step = Math.max(1, Math.floor(n / 200000));
    for (let i = 0, k = 0; i < n; i += step, k++) { c[Math.round(a[i * 4] / 85)]++; us.push(u[i * 4] / 255); }
    const tot = c[0] + c[1] + c[2] + c[3]; us.sort((x, y) => x - y);
    return { measured: (100 * c[0]) / tot, cleaned: (100 * c[1]) / tot, repaired: (100 * c[2]) / tot, uncertain: (100 * c[3]) / tot, medianUnc: us[us.length >> 1] ?? 0 };
  }
  /** Render a slot at native resolution to a PNG blob. */
  async toBlob(what: 'A' | 'B' | 'prov' | 'unc'): Promise<Blob> {
    const gl = this.gl, W = this.w, H = this.h; const t = this.mkTex(W, H, 'u8', null);
    const mode: ViewMode = what === 'A' ? 'single-A' : what === 'B' ? 'single-B' : what === 'prov' ? 'prov' : 'unc-only';
    const keep = this.cross; this.cross = null; this.renderTo(t, W, H, 1, W / 2, H / 2, mode, 0, false); this.cross = keep;
    const px = this.readTex(t, 0, 0, W, H) as Uint8Array; this.drop(t); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const c = document.createElement('canvas'); c.width = W; c.height = H; const img = new ImageData(W, H);
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);   // GL origin is bottom-left
    c.getContext('2d')!.putImageData(img, 0, 0);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG encoding failed'))), 'image/png'));
  }
  destroy() { this.clearSlots(); }
}
const t_fmt = (s: Partial<Record<Slot, Tex>>) => ({ a: s.A?.fmt, b: s.B?.fmt });

let inst: Studio | null = null;
export const getStudio = () => (inst ??= new Studio());
