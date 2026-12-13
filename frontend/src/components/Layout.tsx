import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import Nav from './Nav';
import Footer from './Footer';
import Palette from './Palette';
import Cursor from './Cursor';
import { useT } from '@/i18n';

export default function Layout() {
  const t = useT(); const loc = useLocation(); const [pal, setPal] = useState(false);
  useEffect(() => { scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior }); }, [loc.pathname]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPal((p) => !p); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, []);
  const studio = loc.pathname.startsWith('/studio');
  return (
    <>
      <a className="skip" href="#main">{t('skip')}</a>
      <Nav onSearch={() => setPal(true)} />
      <main id="main" tabIndex={-1}><Outlet /></main>
      {!studio && <Footer />}
      <Palette open={pal} onClose={() => setPal(false)} />
      <Cursor />
    </>
  );
}
