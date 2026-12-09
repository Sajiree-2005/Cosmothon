import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import Icon, { type IconName } from './Icon';
import { useT, type Key } from '@/i18n';
import { useSettings, resolveTheme } from '@/app/settings';
import { useEngine } from '@/api/engine';

const LINKS: { to: string; k: Key; icon: IconName }[] = [
  { to: '/', k: 'nav.home', icon: 'home' }, { to: '/studio', k: 'nav.studio', icon: 'wand' }, { to: '/verify', k: 'nav.verify', icon: 'shield' },
  { to: '/learn', k: 'nav.learn', icon: 'book' }, { to: '/library', k: 'nav.library', icon: 'grid' },
];
export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <svg width="34" height="34" viewBox="0 0 64 64" aria-hidden><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6ee7f9" /><stop offset="1" stopColor="#a78bfa" /></linearGradient></defs><rect width="64" height="64" rx="16" fill="#070b18" stroke="rgba(160,180,255,.3)" /><path d="M32 8l5.5 15.5L53 29l-15.5 5.5L32 50l-5.5-15.5L11 29l15.5-5.5z" fill="url(#lg)" /><circle cx="48" cy="14" r="3" fill="#fbbf24" /></svg>
      <span className="h-display text-xl font-bold tracking-tight">Astro<span className="grad-text">Verity</span></span>
    </span>
  );
}
export function EngineChip() {
  const t = useT(); const kind = useEngine((s) => s.kind);
  const map = { live: ['bg-good', t('engine.live')], demo: ['bg-warn', t('engine.demo')], offline: ['bg-bad', t('engine.offline')], checking: ['bg-muted animate-pulse', t('engine.checking')] } as const;
  const [dot, label] = map[kind];
  return <Link to="/settings" className="chip hover:text-ink" title={label}><span className={`h-2 w-2 rounded-full ${dot}`} />{label}</Link>;
}
export default function Navbar() {
  const t = useT(); const [open, setOpen] = useState(false); const loc = useLocation();
  const s = useSettings(); const light = resolveTheme(s.theme) === 'light';
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => { document.body.classList.toggle('noscroll', open); return () => document.body.classList.remove('noscroll'); }, [open]);
  const cls = ({ isActive }: { isActive: boolean }) => `rounded-full px-4 py-2 text-sm font-semibold transition ${isActive ? 'bg-white/10 text-ink' : 'text-muted hover:text-ink'}`;
  return (
    <header className="sticky top-0 z-40 pt-[env(safe-area-inset-top)]">
      <div className="glass mx-auto mt-3 flex max-w-6xl items-center justify-between gap-3 !rounded-full px-4 py-2 sm:px-5" style={{ width: 'min(100% - 1.5rem, 72rem)' }}>
        <Link to="/" aria-label="AstroVerity home"><Logo /></Link>
        <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">{LINKS.map((l) => <NavLink key={l.to} to={l.to} end={l.to === '/'} className={cls}>{t(l.k)}</NavLink>)}</nav>
        <div className="flex items-center gap-2">
          <span className="hidden sm:block"><EngineChip /></span>
          <button className="btn btn-ghost !min-h-10 !px-3" onClick={() => s.set('theme', light ? 'dark' : 'light')} aria-label={light ? t('set.theme.dark') : t('set.theme.light')}><Icon name={light ? 'moon' : 'sun'} size={18} /></button>
          <button className="btn btn-ghost !min-h-10 !px-3 text-sm" onClick={() => s.set('lang', s.lang === 'en' ? 'hi' : 'en')} aria-label="Language"><Icon name="globe" size={18} /><span className="hidden sm:inline">{s.lang === 'en' ? 'हिं' : 'EN'}</span></button>
          <Link to="/settings" className="btn btn-ghost !min-h-10 !px-3 hidden sm:inline-flex" aria-label={t('nav.settings')}><Icon name="sliders" size={18} /></Link>
          <button className="btn btn-ghost !min-h-10 !px-3 lg:hidden" aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? t('nav.close') : t('nav.open')} onClick={() => setOpen(!open)}><Icon name={open ? 'x' : 'menu'} size={20} /></button>
        </div>
      </div>
      <AnimatePresence>
        {open && (
          <motion.nav id="mobile-nav" aria-label="Mobile" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} className="glass mx-auto mt-2 p-3 lg:hidden" style={{ width: 'min(100% - 1.5rem, 72rem)' }}>
            {[...LINKS, { to: '/settings', k: 'nav.settings' as Key, icon: 'sliders' as IconName }, { to: '/about', k: 'nav.about' as Key, icon: 'info' as IconName }].map((l) => (
              <NavLink key={l.to} to={l.to} end={l.to === '/'} className={({ isActive }) => `flex min-h-12 items-center gap-3 rounded-xl px-4 font-semibold ${isActive ? 'bg-white/10' : 'text-muted'}`}><Icon name={l.icon} />{t(l.k)}</NavLink>
            ))}
            <div className="px-4 pt-3"><EngineChip /></div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
