import { Link } from 'react-router';
import { useT } from '@/i18n';
export default function NotFound() {
  const t = useT();
  return (<div className="notfound wrap"><title>404 · AstroVerity</title><div className="page-bg" /><div><h1 className="serif">404</h1><p className="serif" style={{ fontSize: '2rem' }}>{t('nf.t')}</p><p style={{ color: 'var(--ink-2)', margin: '.5rem 0 1.6rem' }}>{t('nf.d')}</p><Link className="btn btn--primary" to="/">{t('nf.back')}</Link></div></div>);
}
