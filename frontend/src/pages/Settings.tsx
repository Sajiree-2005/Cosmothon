import { useActionState, type ReactNode } from 'react';
import Seg from '@/components/Seg';
import Icon from '@/components/Icon';
import { useSettings, type Guide } from '@/app/settings';
import { useEngine } from '@/api/engine';
import { LiveApi } from '@/api/live';
import { clearLibrary } from '@/api/library';
import { useT, LANGS } from '@/i18n';

const Row = ({ title, children }: { title: string; children: ReactNode }) => <section className="panel set__row"><h2 className="serif">{title}</h2>{children}</section>;
export default function Settings() {
  const t = useT(); const s = useSettings(); const init = useEngine((e) => e.init); const kind = useEngine((e) => e.kind);
  const [msg, test, pending] = useActionState(async () => { try { const h = await new LiveApi(useSettings.getState().apiBase).health(); await init(); return `Connected · ${h.status}${h.version ? ' · v' + h.version : ''}${h.device ? ' · ' + h.device : ''}`; } catch (e) { await init(); return `Not reachable · ${e instanceof Error ? e.message : 'unknown error'}`; } }, '');
  return (<div className="page wrap"><title>Settings · AstroVerity</title><div className="page-bg" />
    <header className="page__head"><p className="mono">Preferences</p><h1 className="serif">{t('set.title')}</h1></header>
    <div className="set grid grid--2">
      <Row title={t('set.theme')}><Seg label={t('set.theme')} value={s.theme} onChange={(v) => s.set('theme', v)} options={[{ id: 'dark', label: t('set.night') }, { id: 'light', label: t('set.paper') }, { id: 'system', label: t('set.system') }]} /></Row>
      <Row title={t('set.text')}><Seg label={t('set.text')} value={s.textSize} onChange={(v) => s.set('textSize', v)} options={[{ id: 'normal', label: t('set.t1') }, { id: 'large', label: t('set.t2') }, { id: 'xlarge', label: t('set.t3') }]} /></Row>
      <Row title={t('set.motion')}><Seg label={t('set.motion')} value={s.motion} onChange={(v) => s.set('motion', v)} options={[{ id: 'auto', label: t('set.m1') }, { id: 'full', label: t('set.m2') }, { id: 'reduced', label: t('set.m3') }]} /></Row>
      <Row title={t('set.q')}><Seg label={t('set.q')} value={s.quality} onChange={(v) => s.set('quality', v)} options={[{ id: 'auto', label: 'Auto' }, { id: 'low', label: 'Light' }, { id: 'medium', label: 'Balanced' }, { id: 'high', label: 'Rich' }, { id: 'off', label: 'Off' }]} /></Row>
      <Row title={t('set.lang')}><Seg label={t('set.lang')} value={s.lang} onChange={(v) => s.set('lang', v)} options={LANGS.map((l) => ({ id: l.id, label: l.label }))} /></Row>
      <Row title={t('set.guide')}><Seg<Guide> label={t('set.guide')} value={s.guide} onChange={(v) => s.set('guide', v)} options={[{ id: 'kid', label: t('set.g1') }, { id: 'explorer', label: t('set.g2') }, { id: 'expert', label: t('set.g3') }]} /></Row>
      <Row title={t('set.cursor')}><label className="switch" style={{ border: 0, padding: 0 }}><input type="checkbox" checked={s.cursor} onChange={(e) => s.set('cursor', e.target.checked)} /><span className="track" /><span><b>{t('set.cursor')}</b><small>A trailing ring on mouse devices.</small></span></label></Row>
      <Row title={t('set.engine')}>
        <Seg label={t('set.engine')} value={s.engineMode} onChange={(v) => s.set('engineMode', v)} options={[{ id: 'auto', label: t('set.e1') }, { id: 'demo', label: t('set.e2') }, { id: 'live', label: t('set.e3') }]} />
        <form action={test} className="row" style={{ alignItems: 'flex-end' }}>
          <label style={{ flex: '1 1 14rem' }}><span className="mono">{t('set.base')}</span><input className="field" value={s.apiBase} onChange={(e) => s.set('apiBase', e.target.value)} placeholder="/api/v1" inputMode="url" autoComplete="off" spellCheck={false} /></label>
          <button className="btn" disabled={pending}><Icon name="refresh" size={16} />{t('set.test')}</button></form>
        <p className="mono" role="status">engine: {kind}{msg ? ` — ${msg}` : ''}</p>
      </Row>
    </div>
    <div style={{ marginTop: '1.4rem' }}><button className="btn" onClick={async () => { if (confirm(`${t('set.erase')}?`)) { await clearLibrary(); s.reset(); localStorage.clear(); location.reload(); } }}><Icon name="trash" size={16} />{t('set.erase')}</button></div>
  </div>);
}
