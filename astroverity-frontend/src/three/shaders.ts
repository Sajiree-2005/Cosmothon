export const backdropVert = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
export const backdropFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime, uSplit, uIntensity, uScroll, uClean, uAspect, uOct, uShowLine, uGrain;
uniform vec2 uMouse;
float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ if (float(i) >= uOct) break; v += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; } return v; }
void main(){
  vec2 uv = vUv; vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  vec2 q = p * 1.6 + uMouse * 0.08 + vec2(uScroll * 0.15, -uScroll * 0.5);
  float t = uTime * 0.02;
  float n1 = fbm(q + vec2(t, -t));
  float n2 = fbm(q * 1.7 - vec2(t * 1.3, 0.0) + n1 * 1.5);
  float neb = smoothstep(0.25, 0.95, n2) * (0.55 + 0.45 * n1);
  vec3 c1 = vec3(0.10, 0.35, 0.62), c2 = vec3(0.42, 0.20, 0.70), c3 = vec3(0.85, 0.28, 0.55);
  vec3 col = mix(c1, c2, n1); col = mix(col, c3, smoothstep(0.55, 0.9, n2) * 0.6);
  vec3 base = mix(vec3(0.010, 0.016, 0.040), vec3(0.030, 0.028, 0.080), uv.y);
  vec3 o = base + col * neb * 0.55 * uIntensity;
  float side = 1.0 - smoothstep(uSplit - 0.002, uSplit + 0.002, uv.x);
  float k = side * (1.0 - uClean) * uGrain;
  float gn = hash21(floor(gl_FragCoord.xy * 0.5) + floor(uTime * 24.0)) - 0.5;
  o += vec3(gn * 0.20, gn * 0.17, gn * 0.24) * k * (0.45 + neb);
  float line = exp(-pow(uv.x - uSplit, 2.0) * 9000.0) * uShowLine;
  o += vec3(0.5, 0.9, 1.0) * line * 0.55;
  float v = smoothstep(1.1, 0.2, length(uv - 0.5)); o *= mix(0.55, 1.0, v);
  gl_FragColor = vec4(o, 1.0);
}
`;
export const starsVert = /* glsl */ `
uniform float uTime, uPixel, uNoise, uSplitNdc, uClean, uWave, uWaveOn;
attribute float aSize; attribute float aPhase; attribute vec3 aColor;
varying vec3 vColor; varying float vAlpha;
float h11(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec4 clip0 = projectionMatrix * mv;
  vec2 ndc = clip0.xy / clip0.w;
  float clean = max(smoothstep(uSplitNdc - 0.05, uSplitNdc + 0.05, ndc.x), uClean);
  float noisy = (1.0 - clean) * uNoise;
  float tick = floor(uTime * 16.0);
  vec2 jit = vec2(h11(aPhase * 91.7 + tick) - 0.5, h11(aPhase * 53.1 + tick * 1.7) - 0.5);
  mv.xy += jit * noisy * 0.7;
  float flick = 1.0 + noisy * (h11(aPhase * 7.3 + tick * 0.7) * 1.4 - 0.7);
  float tw = 1.0 + 0.18 * clean * sin(uTime * (0.8 + h11(aPhase) * 2.4) + aPhase * 6.2831);
  float ring = exp(-pow((length(ndc) - uWave * 1.9) * 4.5, 2.0)) * uWaveOn;
  vec4 clip = projectionMatrix * mv;
  float depth = -mv.z;
  gl_PointSize = aSize * uPixel * (260.0 / max(depth, 1.0)) * flick * tw * (1.0 + ring * 1.8);
  gl_PointSize = clamp(gl_PointSize, 1.0, 38.0 * uPixel);
  vColor = mix(aColor, vec3(0.7, 0.95, 1.0), ring * 0.7);
  vAlpha = (0.55 + 0.45 * clean) * clamp(1.4 - depth / 260.0, 0.0, 1.0) * (1.0 + ring);
  gl_Position = clip;
}
`;
export const starsFrag = /* glsl */ `
precision highp float;
varying vec3 vColor; varying float vAlpha;
void main(){
  vec2 c = gl_PointCoord - 0.5; float d = length(c);
  float a = smoothstep(0.5, 0.0, d); a = pow(a, 1.7);
  float core = smoothstep(0.12, 0.0, d);
  gl_FragColor = vec4(vColor * (a + core) * vAlpha, a * vAlpha);
}
`;
