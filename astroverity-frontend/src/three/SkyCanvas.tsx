import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { backdropFrag, backdropVert, starsFrag, starsVert } from './shaders';
import { sceneState } from './sceneState';
import { mulberry32 } from '@/lib/utils';

const COUNTS = { low: 1400, medium: 3400, high: 7500 } as const;
export type Q = 'low' | 'medium' | 'high';

function Backdrop({ q, animate }: { q: Q; animate: boolean }) {
  const mat = useRef<THREE.ShaderMaterial>(null);
  const size = useThree((s) => s.size);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 }, uSplit: { value: -1 }, uIntensity: { value: 1 }, uScroll: { value: 0 }, uClean: { value: 0 }, uAspect: { value: 1 },
    uOct: { value: q === 'low' ? 3 : q === 'medium' ? 4 : 5 }, uShowLine: { value: 0 }, uGrain: { value: 1 }, uMouse: { value: new THREE.Vector2() },
  }), [q]);
  useFrame(({ clock }) => {
    const u = mat.current!.uniforms, s = sceneState;
    u.uTime.value = animate ? clock.elapsedTime : 3;
    u.uAspect.value = size.width / size.height;
    u.uSplit.value = s.mode === 'hero' ? s.split : s.mode === 'processing' ? 2 : -1;
    u.uShowLine.value = s.mode === 'hero' ? 1 : 0;
    u.uClean.value = s.clean; u.uScroll.value = s.scroll; u.uIntensity.value = s.intensity;
    u.uMouse.value.set(s.px, s.py);
  });
  return (
    <mesh frustumCulled={false} renderOrder={-10}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial ref={mat} vertexShader={backdropVert} fragmentShader={backdropFrag} uniforms={uniforms} depthTest={false} depthWrite={false} />
    </mesh>
  );
}

function Stars({ q, animate }: { q: Q; animate: boolean }) {
  const mat = useRef<THREE.ShaderMaterial>(null);
  const gl = useThree((s) => s.gl);
  const geo = useMemo(() => {
    const n = COUNTS[q], rnd = mulberry32(42);
    const pos = new Float32Array(n * 3), size = new Float32Array(n), phase = new Float32Array(n), color = new Float32Array(n * 3);
    const tints = [[1, 0.9, 0.8], [0.8, 0.9, 1], [1, 1, 1], [1, 0.8, 0.9]];
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (rnd() - 0.5) * 150; pos[i * 3 + 1] = (rnd() - 0.5) * 90; pos[i * 3 + 2] = -rnd() * 260 + 20;
      size[i] = 0.5 + Math.pow(rnd(), 5) * 3.2; phase[i] = rnd();
      const t = tints[(rnd() * tints.length) | 0];
      color.set(t, i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1)); g.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    return g;
  }, [q]);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPixel: { value: 1 }, uNoise: { value: 1 }, uSplitNdc: { value: -3 }, uClean: { value: 0 }, uWave: { value: 0 }, uWaveOn: { value: 0 } }), []);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame(({ clock, camera, pointer }) => {
    const s = sceneState, u = mat.current!.uniforms, t = clock.elapsedTime;
    if (animate) {
      s.px += (pointer.x - s.px) * 0.05; s.py += (pointer.y - s.py) * 0.05;
      if (s.mode === 'hero' && performance.now() - lastPointer.t > 2600) s.splitTarget = 0.5 + 0.32 * Math.sin(t * 0.45);
      s.split += (s.splitTarget - s.split) * 0.09;
      const ct = s.mode === 'processing' ? s.progress : s.cleanTarget;
      s.clean += (ct - s.clean) * 0.04;
      camera.position.z += (-s.scroll * 85 - camera.position.z) * 0.06;
      camera.position.x += (s.px * 2.4 - camera.position.x) * 0.04; camera.position.y += (s.py * 1.4 - camera.position.y) * 0.04;
      camera.rotation.z = Math.sin(t * 0.05) * 0.02;
    }
    u.uTime.value = animate ? t : 3; u.uPixel.value = gl.getPixelRatio();
    u.uSplitNdc.value = s.mode === 'hero' ? s.split * 2 - 1 : s.mode === 'processing' ? 3 : -3;
    u.uClean.value = s.mode === 'hero' ? 0 : s.clean;
    u.uNoise.value = s.mode === 'calm' ? 0.0 : 1;
    u.uWaveOn.value = s.mode === 'processing' ? 1 : 0; u.uWave.value = ((s.progress * 1.0) + (animate ? (t * 0.15) % 1 : 0) * 0.35);
  });
  return (
    <points geometry={geo} frustumCulled={false}>
      <shaderMaterial ref={mat} vertexShader={starsVert} fragmentShader={starsFrag} uniforms={uniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}
const lastPointer = { t: 0 };

function Pulse({ animate }: { animate: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (animate) return;
    const id = setInterval(invalidate, 250);
    return () => clearInterval(id);
  }, [animate, invalidate]);
  return null;
}

export default function SkyCanvas({ quality, animate }: { quality: Q; animate: boolean }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState === 'visible');
    const onMove = (e: PointerEvent) => { lastPointer.t = performance.now(); sceneState.splitTarget = Math.min(0.97, Math.max(0.03, e.clientX / window.innerWidth)); };
    document.addEventListener('visibilitychange', onVis); window.addEventListener('pointermove', onMove, { passive: true });
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pointermove', onMove); };
  }, []);
  return (
    <Canvas
      dpr={[1, quality === 'high' ? 1.75 : 1.25]} frameloop={!visible ? 'never' : animate ? 'always' : 'demand'}
      gl={{ antialias: false, alpha: false, powerPreference: quality === 'low' ? 'low-power' : 'high-performance' }}
      camera={{ fov: 60, near: 0.1, far: 400, position: [0, 0, 0] }} style={{ pointerEvents: 'none' }}
    >
      <Backdrop q={quality} animate={animate} />
      <Stars q={quality} animate={animate} />
      <Pulse animate={animate} />
    </Canvas>
  );
}
