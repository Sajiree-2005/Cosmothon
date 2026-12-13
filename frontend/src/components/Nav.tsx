import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router';
import Icon from './Icon';
import { useT, type Key } from '@/i18n';
import { useSettings, resolveTheme } from '@/app/settings';
import { useEngine } from '@/api/engine';
import { useGo } from '@/app/nav';

const LINKS: [string, Key][] = [['/studio', 'nav.studio'], ['/lab', 'nav.lab'], ['/learn', 'nav.learn'], ['/plates', 'nav.plates']];

export function Mark({ size = 26 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden><circle cx="32" cy="32" r="19" fill="none" stroke="var(--accent)" strokeWidth="3" /><path d="M32 6v11M32 47v11M6 32h11M47 32h11" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /><circle cx="32" cy="32" r="4.5" fill="var(--accent)" /></svg>);
}
export function EngineChip() {
  const t = useT(); const kind = useEngine((s) => s.kind);
  const m = { live: ['dot--ok', t('engine.live')], preview: ['dot--warn', t('engine.demo')], offline: ['dot--bad', t('engine.offline')], checking: ['', t('engine.checking')] } as const;
  return <Link to="/settings" className="chip" title={m[kind][1]}><span className={`dot ${m[kind][0]}`} />{m[kind][1]}</Link>;
}
export default function Nav({ onSearch }: { onSearch: () => void }) {
  const t = useT(); const s = useSettings(); const go = useGo(); const [scrolled, setScrolled] = useState(false);
  const light = resolveTheme(s.theme) === 'light';
  useEffect(() => { const f = () => setScrolled(scrollY > 24); f(); addEventListener('scroll', f, { passive: true }); return () => removeEventListener('scroll', f); }, []);
  return (
    <header className={`nav ${scrolled ? 'nav--solid' : ''}`}>
      <div className="wrap nav__in">
        <Link to="/" className="nav__brand" aria-label="AstroVerity"><Mark /><span className="serif">Astro<i>Verity</i></span></Link>
        <nav className="nav__links" aria-label="Main">{LINKS.map(([to, k]) => <NavLink key={to} to={to} onClick={(e) => { e.preventDefault(); go(to); }}>{t(k)}</NavLink>)}</nav>
        <div className="nav__right">
          <button className="nav__search" onClick={onSearch} aria-label={t('nav.search')}><Icon name="search" size={16} /><span>{t('nav.search')}</span><kbd className="kbd">⌘K</kbd></button>
          <button className="btn btn--icon btn--sm" onClick={() => s.set('theme', light ? 'dark' : 'light')} aria-label={light ? t('set.night') : t('set.paper')}><Icon name={light ? 'moon' : 'sun'} size={17} /></button>
          <button className="btn btn--icon btn--sm nav__menu" popoverTarget="menu" aria-label={t('nav.menu')}><Icon name="menu" size={18} /></button>
        </div>
      </div>
      <div id="menu" popover="auto" className="drawer">
        <button className="btn btn--icon" popoverTarget="menu" popoverTargetAction="hide" aria-label={t('nav.close')}><Icon name="x" /></button>
        <nav aria-label="Mobile">{[['/', 'Home'], ...LINKS.map(([to, k]) => [to, t(k)]), ['/settings', t('nav.settings')]].map(([to, label], i) => (
          <a key={to} href={to} style={{ '--i': i } as React.CSSProperties} onClick={(e) => { e.preventDefault(); document.getElementById('menu')?.hidePopover?.(); go(to); }}><span className="mono">0{i + 1}</span><span className="serif">{label}</span></a>
        ))}</nav>
        <EngineChip />
      </div>
    </header>
  );
}
