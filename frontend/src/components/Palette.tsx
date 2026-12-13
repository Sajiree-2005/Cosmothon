import { useEffect, useMemo, useRef, useState } from 'react';
import Icon, { type IconName } from './Icon';
import { useT } from '@/i18n';
import { useSettings, resolveTheme } from '@/app/settings';
import { useGo } from '@/app/nav';

const KEYWORDS: Record<string, string> = { home: 'start landing', studio: 'clean process upload', sample: 'demo example try', stack: 'frames demo example', lab: 'trust verify proof tests', learn: 'guide help explain', plates: 'library archive saved history', settings: 'preferences options', theme: 'dark light night paper', lang: 'language hindi english' };
interface Cmd { id: string; label: string; hint?: string; icon: IconName; run: () => void }

export default function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT(); const go = useGo(); const s = useSettings();
  const dlg = useRef<HTMLDialogElement>(null); const [q, setQ] = useState(''); const [i, setI] = useState(0);
  const cmds: Cmd[] = useMemo(() => [
    { id: 'home', label: 'Home', icon: 'home', run: () => go('/') }, { id: 'studio', label: t('nav.studio'), hint: 'G S', icon: 'wand', run: () => go('/studio') },
    { id: 'sample', label: t('hero.sample'), icon: 'star', run: () => go('/studio?sample=single') }, { id: 'stack', label: t('s.stack'), icon: 'layers', run: () => go('/studio?sample=stack') },
    { id: 'lab', label: t('nav.lab'), icon: 'shield', run: () => go('/lab') }, { id: 'learn', label: t('nav.learn'), icon: 'book', run: () => go('/learn') },
    { id: 'plates', label: t('nav.plates'), icon: 'grid', run: () => go('/plates') }, { id: 'settings', label: t('nav.settings'), icon: 'sliders', run: () => go('/settings') },
    { id: 'theme', label: resolveTheme(s.theme) === 'light' ? t('set.night') : t('set.paper'), hint: 'Theme', icon: 'sun', run: () => s.set('theme', resolveTheme(s.theme) === 'light' ? 'dark' : 'light') },
    { id: 'lang', label: s.lang === 'en' ? 'हिन्दी' : 'English', hint: 'Language', icon: 'globe', run: () => s.set('lang', s.lang === 'en' ? 'hi' : 'en') },
  ], [t, go, s]);
  const list = cmds.filter((c) => `${c.label} ${c.id} ${KEYWORDS[c.id] ?? ''}`.toLowerCase().includes(q.toLowerCase().trim()));
  useEffect(() => { const d = dlg.current!; if (open && !d.open) { d.showModal(); setQ(''); setI(0); } if (!open && d.open) d.close(); }, [open]);
  const run = (c?: Cmd) => { if (!c) return; onClose(); c.run(); };
  return (
    <dialog ref={dlg} className="palette" onClose={onClose} onClick={(e) => { if (e.target === dlg.current) onClose(); }} aria-label="Command palette">
      <div className="palette__in">
        <div className="palette__q"><Icon name="search" size={18} /><input autoFocus aria-label={t('nav.search')} placeholder={t('nav.search')} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(list.length - 1, x + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); } else if (e.key === 'Enter') run(list[i]); }} /><kbd className="kbd">esc</kbd></div>
        <ul role="listbox" aria-label="Commands">{list.map((c, n) => (
          <li key={c.id} role="option" aria-selected={n === i} onMouseEnter={() => setI(n)} onClick={() => run(c)}><Icon name={c.icon} size={17} /><span>{c.label}</span>{c.hint && <em className="mono">{c.hint}</em>}</li>
        ))}{!list.length && <li className="palette__none">No match</li>}</ul>
      </div>
    </dialog>
  );
}
