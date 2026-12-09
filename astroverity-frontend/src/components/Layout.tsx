import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import SkyBackground from '@/three/SkyBackground';
import Navbar from './Navbar';
import Footer from './Footer';
import { useSettings } from '@/app/settings';
import { useT } from '@/i18n';
import { sceneState } from '@/three/sceneState';

export default function Layout() {
  const loc = useLocation(); const t = useT(); const m = useSettings((s) => s.motion);
  useEffect(() => { window.scrollTo({ top: 0 }); if (loc.pathname !== '/') { sceneState.scroll = 0; if (sceneState.mode === 'hero') sceneState.mode = 'calm'; } }, [loc.pathname]);
  return (
    <MotionConfig reducedMotion={m === 'reduced' ? 'always' : m === 'full' ? 'never' : 'user'}>
      <SkyBackground />
      <a href="#main" className="skip-link">{t('skip')}</a>
      <Navbar />
      <AnimatePresence mode="wait" initial={false}>
        <motion.main key={loc.pathname.split('/')[1] ?? ''} id="main" tabIndex={-1} initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -8, filter: 'blur(4px)' }} transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }} className="outline-none">
          <Outlet />
        </motion.main>
      </AnimatePresence>
      <Footer />
    </MotionConfig>
  );
}
