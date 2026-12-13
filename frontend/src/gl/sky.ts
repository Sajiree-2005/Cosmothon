import { FULLSCREEN_VS, program, uniforms } from './util';

const FS = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime, uChapter, uTheme, uLensR, uLensOn, uMotion, uQ, uDpr;
uniform vec2 uLens;
out vec4 outColor;

float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0., a = .5; int n = uQ > .6 ? 5 : 3; for (int i = 0; i < 5; i++){ if (i >= n) break; v += a * vnoise(p); p = p * 2.03 + vec2(11.3, 7.1); a *= .5; } return v; }

vec3 stars(vec2 uv, float S, float seed, float dens, float t, float sharp){
  vec2 p = uv * S; vec2 c0 = floor(p); vec3 acc = vec3(0.);
  float pxPerCell = uRes.y / S;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
    vec2 c = c0 + vec2(float(i), float(j));
    float r = hash12(c + seed); if (r > dens) continue;
    vec2 o = hash22(c + seed * 1.7); vec2 sp = c + .14 + .72 * o;
    float m = hash12(c * 1.31 + seed * 5.); float mag = pow(m, 3.2);
    float d = length(p - sp);
    float sigPx = (.75 + 1.7 * mag) * sharp; float sg = sigPx * uDpr / pxPerCell;
    float core = exp(-d * d / (2. * sg * sg));
    float halo = exp(-d / (sg * 5.)) * .05 * mag;
    vec2 q = abs(p - sp);
    float spike = mag > .5 ? (exp(-q.x * q.x / (sg * sg * .08)) * exp(-q.y / (sg * 14.)) + exp(-q.y * q.y / (sg * sg * .08)) * exp(-q.x / (sg * 14.))) * .45 * mag : 0.;
    float tw = 1. + .18 * sin(t * (1. + 3. * o.x) + o.y * 40.) * uMotion;
    vec3 tint = mix(vec3(1., .74, .52), vec3(.66, .8, 1.), hash12(c + seed * 9.1));
    acc += tint * (core * (.3 + 2.2 * mag) + halo + spike) * tw;
  }
  return acc;
}

vec3 sky(vec2 fc, vec2 off, float t, float trailMask){
  vec2 uv = fc / uRes.y + off;
  float asp = uRes.x / uRes.y;
  vec2 q = uv - vec2(asp * .5, .5);
  float ang = .5; vec2 dir = vec2(cos(ang), sin(ang));
  float along = dot(q, dir), perp = dot(q, vec2(-dir.y, dir.x));
  float warp = fbm(uv * 2.1 + 3.) * .34;
  float band = exp(-pow((perp + warp - .04) / .27, 2.));
  float dust = fbm(uv * 5.4 + vec2(8., 2.));
  float glow = band * (.5 + .75 * fbm(uv * 3.1 + 1.7)) * (1. - .8 * smoothstep(.46, .72, dust) * band);
  vec3 warm = vec3(.98, .6, .3), cool = vec3(.3, .46, .95);
  vec3 col = vec3(.010, .013, .026) + glow * .24 * mix(cool, warm, smoothstep(-.55, .65, along + warp));
  float dens = .105 + .3 * band;
  vec3 s = stars(uv, 46., 1., dens, t, 1.) * .72 + stars(uv, 92., 7., dens * .9, t, 1.) * .42;
  if (uQ > .45) s += stars(uv, 170., 13., dens * .8, t, 1.) * .3;
  col += s;
  // satellite trail (diagonal), removed by a sweep in chapter 5
  vec2 a = vec2(asp * .02, .24), b = vec2(asp * .98, .78); vec2 ab = b - a; float h = clamp(dot(uv - a, ab) / dot(ab, ab), 0., 1.);
  float dl = length(uv - a - ab * h);
  col += vec3(.95, .93, .9) * exp(-dl * dl * (uRes.y * uRes.y) / (2. * 1.6 * 1.6 * uDpr * uDpr)) * .55 * trailMask * (.6 + .4 * sin(h * 80.));
  return col;
}

vec3 gnoise(vec2 fc, float t){
  float f = floor(t * 24.);
  vec3 a = vec3(hash12(fc + f * 1.7), hash12(fc + f * 2.3 + 11.), hash12(fc + f * 3.1 + 23.));
  vec3 b = vec3(hash12(fc * 1.3 + f * 1.1 + 5.), hash12(fc * 1.3 + f * 1.9 + 17.), hash12(fc * 1.3 + f * 2.7 + 29.));
  vec3 c = vec3(hash12(fc * .7 + f * .9 + 3.), hash12(fc * .7 + f * 1.4 + 13.), hash12(fc * .7 + f * 2.2 + 31.));
  return (a + b + c - 1.5) * 2.;
}

void main(){
  vec2 fc = gl_FragCoord.xy; float ch = uChapter; float asp = uRes.x / uRes.y;
  vec2 uv = fc / uRes.y;
  float t = uTime;
  // chapter windows (section i spans chapter values [i, i+1))
  float stackP = smoothstep(3.1, 3.9, ch);
  float ai = smoothstep(4.0, 4.7, ch);
  float cta = smoothstep(5.85, 6.0, ch);
  float trust = smoothstep(5.0, 5.2, ch) * (1. - smoothstep(5.85, 6.0, ch));
  float sweepX = mix(-.1, asp + .1, smoothstep(5.25, 5.8, ch));
  float trail5 = smoothstep(4.9, 5.0, ch) * (1. - cta) * (uv.x > sweepX ? 1. : 0.);
  float trailGhost = (1. - smoothstep(3.5, 3.95, ch));

  vec3 S = sky(fc, vec2(0.), t, trail5);
  float K = 1.;
  if (ch > 2.9 && ch < 4.1){
    float sp = (1. - stackP) * .014 * smoothstep(2.9, 3.2, ch);
    vec3 acc = S;
    float G = uQ > .6 ? 4. : 2.;
    for (int k = 1; k < 4; k++){ if (float(k) >= G) break; vec2 o = (hash22(vec2(float(k), 3.7)) - .5) * 2. * sp; acc += sky(fc, o, t, k == 1 ? trailGhost : 0.); }
    S = acc / G; K = mix(1., G, stackP);
  }
  // lens (hero) : clean region following the pointer
  float lensD = length(uv - uLens);
  float lens = (1. - smoothstep(uLensR - .004, uLensR + .002, lensD)) * uLensOn;
  float clean = max(max(lens, ai), cta);
  float chB = 1. + .9 * smoothstep(.7, 1.3, ch) * (1. - smoothstep(2.0, 2.6, ch));
  float lum = dot(S, vec3(.3, .55, .15));
  float amp = .30 * chB / sqrt(K) * (1. - clean);
  vec3 N = gnoise(fc, t) * amp * sqrt(.03 + lum) * vec3(1., .96, 1.06);
  vec3 col = S + N;

  // chapter 2: hot pixels flagged, then repaired
  float hotVis = smoothstep(1.85, 2.1, ch) * (1. - smoothstep(2.8, 3.0, ch));
  if (hotVis > .01){
    vec2 cell = floor(fc / (7. * uDpr));
    float hp = hash12(cell + 91.);
    float isHot = step(hp, .0034);
    vec2 inCell = fract(fc / (7. * uDpr));
    float box = step(.12, inCell.x) * step(inCell.x, .88) * step(.12, inCell.y) * step(inCell.y, .88);
    float repair = smoothstep(2.4, 2.72, ch);
    vec3 hotc = mix(vec3(1., .22, .12) * 2.2, vec3(.2, 1., .5), repair);
    col = mix(col, hotc, isHot * box * hotVis * (1. - .0));
    float ringd = length(fc - (cell + .5) * 7. * uDpr);
    col += isHot * hotVis * vec3(1., .3, .2) * (1. - repair) * (1. - smoothstep(14. * uDpr, 18. * uDpr, ringd)) * smoothstep(12. * uDpr, 14. * uDpr, ringd) * .8;
  }
  // chapter 3: tiny alignment ticks around bright stars when frames converge
  // chapter 4: AI wave
  float waveR = (ch - 4.0) * 1.2;
  float wv = exp(-pow((length(uv - vec2(asp * .5, .5)) - waveR) * 16., 2.)) * step(4.0, ch) * (1. - smoothstep(4.7, 5.0, ch));
  col += vec3(1., .72, .35) * wv * .35;
  // chapter 5: trust markers on bright stars
  if (trust > .01){
    vec2 p = uv * 46.; vec2 c0 = floor(p); float dens = .17 + .4 * .0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
      vec2 c = c0 + vec2(float(i), float(j));
      if (hash12(c + 1.) > .105) continue;
      float m = hash12(c * 1.31 + 5.); if (m < .84) continue;
      vec2 sp = c + .14 + .72 * hash22(c + 1.7); float d = length(p - sp) * uRes.y / 46. / uDpr;
      float ring = 1. - smoothstep(.6, 1.6, abs(d - 15.));
      float k = hash12(c + 77.);
      vec3 mc = k < .55 ? vec3(.35, 1., .55) : k < .8 ? vec3(.4, .65, 1.) : k < .92 ? vec3(1., .85, .3) : vec3(1., .35, .3);
      col += mc * ring * trust * .9;
    }
    // trail outline (repaired region) once swept
    vec2 a = vec2(asp * .02, .24), b = vec2(asp * .98, .78), ab = b - a; float h = clamp(dot(uv - a, ab) / dot(ab, ab), 0., 1.);
    float dl = length(uv - a - ab * h) * uRes.y / uDpr; float dash = step(.5, fract(h * 60.));
    float outline = (1. - smoothstep(.5, 1.4, abs(dl - 14.))) * dash * step(uv.x, sweepX) * trust;
    col += vec3(1., .35, .3) * outline * .9;
  }
  // tone map + vignette
  col = 1. - exp(-col * 1.35);
  float vg = 1. - smoothstep(.25, 1.25, length((fc / uRes - .5) * vec2(1.1, 1.))); col *= mix(.5, 1., vg);
  // lens ring (reticle)
  if (uLensOn > .01){
    float ring = 1. - smoothstep(.4 * uDpr, 2.2 * uDpr, abs(lensD - uLensR) * uRes.y);
    float ang = atan(uv.y - uLens.y, uv.x - uLens.x);
    float tick = step(.82, fract(ang * 40. / 6.2831853)) * (1. - smoothstep(0., 9. * uDpr, abs(lensD - uLensR - .006) * uRes.y));
    float cross = ((1. - smoothstep(0., 1.2 * uDpr, abs(uv.x - uLens.x) * uRes.y)) + (1. - smoothstep(0., 1.2 * uDpr, abs(uv.y - uLens.y) * uRes.y))) * (1. - smoothstep(8. * uDpr, 14. * uDpr, lensD * uRes.y));
    col += vec3(1., .72, .3) * (ring * .9 + tick * .6 + cross * .7) * uLensOn;
  }
  // paper (light) theme = printed star atlas
  if (uTheme > .5){
    float l = clamp(dot(col, vec3(.3, .55, .15)) * 1.5, 0., 1.);
    col = mix(vec3(.94, .915, .86), vec3(.09, .08, .07), pow(l, .85));
  }
  col += (hash12(fc + t) - .5) / 255.;
  outColor = vec4(col, 1.);
}`;

export interface SkyController {
  setChapter(c: number): void; setLens(x: number, y: number): void; setTheme(light: boolean): void; setMotion(on: boolean): void;
  resize(): void; render(): void; start(): void; stop(): void; destroy(): void; readonly lensR: number;
}
export function createSky(canvas: HTMLCanvasElement, quality: 'low' | 'medium' | 'high'): SkyController {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: quality === 'low' ? 'low-power' : 'high-performance', preserveDrawingBuffer: false })!;
  if (!gl) throw new Error('WebGL2 unavailable');
  const prog = program(gl, FULLSCREEN_VS, FS);
  const U = uniforms(gl, prog, ['uRes', 'uTime', 'uChapter', 'uTheme', 'uLensR', 'uLensOn', 'uMotion', 'uQ', 'uDpr', 'uLens']);
  const vao = gl.createVertexArray();
  const scale = quality === 'low' ? 0.5 : quality === 'medium' ? 0.72 : 1;
  let chapter = 0, lx = .5, ly = .5, light = false, motion = true, raf = 0, running = false, t0 = performance.now(), lensR = .2, w = 1, h = 1, dpr = 1, lost = false;
  const api: SkyController = {
    get lensR() { return lensR; },
    setChapter(c) { chapter = c; }, setLens(x, y) { lx = x; ly = y; }, setTheme(l) { light = l; }, setMotion(m) { motion = m; },
    resize() {
      dpr = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : 1.5) * scale;
      const cw = canvas.clientWidth || window.innerWidth, ch = canvas.clientHeight || window.innerHeight;
      w = Math.max(2, Math.floor(cw * dpr)); h = Math.max(2, Math.floor(ch * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      lensR = .27 * Math.min(1, (cw / ch) * .95);
    },
    render() {
      if (lost) return;
      gl.viewport(0, 0, w, h); gl.useProgram(prog); gl.bindVertexArray(vao);
      gl.uniform2f(U.uRes, w, h); gl.uniform1f(U.uTime, motion ? (performance.now() - t0) / 1000 : 4.2); gl.uniform1f(U.uChapter, chapter);
      gl.uniform1f(U.uTheme, light ? 1 : 0); gl.uniform1f(U.uLensR, lensR); gl.uniform1f(U.uLensOn, 1 - Math.min(1, Math.max(0, (chapter - .9) / .5)));
      gl.uniform1f(U.uMotion, motion ? 1 : 0); gl.uniform1f(U.uQ, quality === 'low' ? .4 : .8); gl.uniform1f(U.uDpr, dpr);
      gl.uniform2f(U.uLens, lx * (w / h), ly);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    start() { if (running) return; running = true; const loop = () => { if (!running) return; api.render(); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); },
    stop() { running = false; cancelAnimationFrame(raf); },
    destroy() { api.stop(); gl.deleteProgram(prog); gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; });
  api.resize();
  return api;
}
