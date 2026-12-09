import { Link } from 'react-router';
import { Logo } from './Navbar';
import { useT } from '@/i18n';

export default function Footer() {
  const t = useT();
  return (
    <footer className="mx-auto mt-24 w-[min(100%-1.5rem,72rem)] pb-[calc(2rem+env(safe-area-inset-bottom))]">
      <div className="glass flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div><Logo /><p className="mt-2 text-sm text-muted">{t('footer.tag')}</p><p className="mt-1 text-xs text-muted">{t('footer.privacy')}</p></div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold text-muted">
          <Link className="hover:text-ink" to="/studio">{t('nav.studio')}</Link><Link className="hover:text-ink" to="/verify">{t('nav.verify')}</Link><Link className="hover:text-ink" to="/learn">{t('nav.learn')}</Link>
          <Link className="hover:text-ink" to="/library">{t('nav.library')}</Link><Link className="hover:text-ink" to="/settings">{t('nav.settings')}</Link><Link className="hover:text-ink" to="/about">{t('nav.about')}</Link>
        </nav>
      </div>
    </footer>
  );
}
