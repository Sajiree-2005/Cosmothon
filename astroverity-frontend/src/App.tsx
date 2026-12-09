import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes } from 'react-router';
import Layout from '@/components/Layout';
import { useSettings, resolveTheme, prefersReducedMotion } from '@/app/settings';
import { useEngine } from '@/api/engine';
import Home from '@/pages/Home';

const Studio = lazy(() => import('@/pages/Studio'));
const Results = lazy(() => import('@/pages/Results'));
const Verify = lazy(() => import('@/pages/Verify'));
const Learn = lazy(() => import('@/pages/Learn'));
const Library = lazy(() => import('@/pages/Library'));
const Settings = lazy(() => import('@/pages/Settings'));
const About = lazy(() => import('@/pages/About'));
const NotFound = lazy(() => import('@/pages/NotFound'));

function useApplySettings() {
  const s = useSettings(); const init = useEngine((e) => e.init);
  useEffect(() => {
    const apply = () => { const r = resolveTheme(s.theme); const d = document.documentElement; d.dataset.theme = r; d.dataset.textsize = s.textSize; d.dataset.motion = prefersReducedMotion(s.motion) ? 'reduced' : 'full'; d.lang = s.lang; document.querySelector('meta[name=theme-color]')?.setAttribute('content', r === 'dark' ? '#05070f' : '#f3f6ff'); };
    apply();
    const mq = matchMedia('(prefers-color-scheme: light)'); mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [s.theme, s.textSize, s.motion, s.lang]);
  useEffect(() => { void init(); }, [s.engineMode, s.apiBase, init]);
}

export default function App() {
  useApplySettings();
  return (
    <Suspense fallback={<div className="grid min-h-dvh place-items-center text-muted" role="status">Loading…</div>}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="studio" element={<Studio />} />
          <Route path="results/:id" element={<Results />} />
          <Route path="verify" element={<Verify />} />
          <Route path="learn" element={<Learn />} />
          <Route path="library" element={<Library />} />
          <Route path="settings" element={<Settings />} />
          <Route path="about" element={<About />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
