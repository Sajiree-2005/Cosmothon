import { Link } from 'react-router';
import { Mark } from './Nav';
import { useT } from '@/i18n';

export default function Footer() {
  const t = useT();
  return (
    <footer className="foot"><div className="wrap foot__in">
      <div><Link to="/" className="nav__brand"><Mark /><span className="serif">Astro<i>Verity</i></span></Link><p className="foot__tag serif">{t('footer.tag')}</p><p className="mono">{t('footer.priv')}</p></div>
      <nav aria-label="Footer"><Link to="/studio">{t('nav.studio')}</Link><Link to="/lab">{t('nav.lab')}</Link><Link to="/learn">{t('nav.learn')}</Link><Link to="/plates">{t('nav.plates')}</Link><Link to="/settings">{t('nav.settings')}</Link></nav>
    </div></footer>
  );
}
