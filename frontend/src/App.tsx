import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes } from 'react-router';
import Layout from '@/components/Layout';
import Home from '@/pages/Home';
import { useSettings, resolveTheme, reducedMotion } from '@/app/settings';
import { useEngine } from '@/api/engine';

const Studio = lazy(() => import('@/pages/Studio'));
const Lab = lazy(() => import('@/pages/Lab'));
const Learn = lazy(() => import('@/pages/Learn'));
const Plates = lazy(() => import('@/pages/Plates'));
const Settings = lazy(() => import('@/pages/Settings'));
const NotFound = lazy(() => import('@/pages/NotFound'));

function useApplySettings() {
  const s = useSettings(); const init = useEngine((e) => e.init);
  useEffect(() => {
    const apply = () => {
      const d = document.documentElement, th = resolveTheme(s.theme);
      d.dataset.theme = th; d.dataset.motion = reducedMotion(s.motion) ? 'reduced' : 'full'; d.lang = s.lang;
      d.style.setProperty('--text-scale', String({ normal: 1, large: 1.125, xlarge: 1.25 }[s.textSize]));
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', th === 'dark' ? '#0b0c10' : '#efeadf');
    };
    apply();
    const a = matchMedia('(prefers-color-scheme: light)'), b = matchMedia('(prefers-reduced-motion: reduce)');
    a.addEventListener('change', apply); b.addEventListener('change', apply);
    return () => { a.removeEventListener('change', apply); b.removeEventListener('change', apply); };
  }, [s.theme, s.motion, s.lang, s.textSize]);
  useEffect(() => { void init(); }, [s.engineMode, s.apiBase, init]);
}

export default function App() {
  useApplySettings();
  return (
    <Suspense fallback={<div className="route-loading mono" role="status">Loading</div>}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="studio" element={<Studio />} />
          <Route path="studio/:id" element={<Studio />} />
          <Route path="lab" element={<Lab />} />
          <Route path="learn" element={<Learn />} />
          <Route path="plates" element={<Plates />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
