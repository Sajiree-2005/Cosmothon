import { lazy, Suspense, useEffect, useState } from 'react';
import { useSettings, resolveQuality, resolveTheme, prefersReducedMotion, detectWebGL } from '@/app/settings';
import { CanvasBoundary } from './CanvasBoundary';

const SkyCanvas = lazy(() => import('./SkyCanvas'));

export function StaticSky() {
  return (
    <div aria-hidden className="absolute inset-0" style={{ background: 'radial-gradient(900px 600px at 15% 10%, rgba(80,120,255,.25), transparent 60%), radial-gradient(800px 600px at 90% 20%, rgba(170,90,255,.22), transparent 60%), radial-gradient(900px 700px at 50% 110%, rgba(255,90,170,.16), transparent 60%), #05070f' }}>
      <div className="absolute inset-0 opacity-60" style={{ backgroundImage: 'radial-gradient(1.2px 1.2px at 20px 30px,#fff,transparent),radial-gradient(1px 1px at 120px 90px,#cfe,transparent),radial-gradient(1.4px 1.4px at 200px 160px,#fff,transparent),radial-gradient(1px 1px at 60px 180px,#fde,transparent)', backgroundSize: '240px 220px' }} />
    </div>
  );
}

/** Fixed full-screen sky. Falls back to a static CSS sky on light theme, 'off' quality, no WebGL or on any 3D error. */
export default function SkyBackground() {
  const s = useSettings();
  const [ok, setOk] = useState(false);
  useEffect(() => { setOk(detectWebGL()); }, []);
  const light = resolveTheme(s.theme) === 'light';
  const q = resolveQuality(s.quality3d);
  const reduced = prefersReducedMotion(s.motion);
  const use3d = ok && !light && q !== 'off';
  return (
    <div aria-hidden className="fixed inset-0 -z-10 overflow-hidden" style={{ background: light ? 'transparent' : '#05070f' }}>
      {light ? null : <StaticSky />}
      {use3d && (
        <CanvasBoundary fallback={null}>
          <Suspense fallback={null}>
            <div className="absolute inset-0"><SkyCanvas quality={q} animate={!reduced} /></div>
          </Suspense>
        </CanvasBoundary>
      )}
    </div>
  );
}
