import { Link } from 'react-router';
import { motion } from 'motion/react';
import Icon from '@/components/Icon';
import { useT } from '@/i18n';

export default function NotFound() {
  const t = useT();
  return (
    <div className="mx-auto grid min-h-[60dvh] w-[min(100%-1.5rem,40rem)] place-items-center text-center">
      <div>
        <motion.div animate={{ rotate: [0, 8, -8, 0], y: [0, -10, 0] }} transition={{ repeat: Infinity, duration: 6 }} className="mx-auto mb-6 w-fit text-accent"><Icon name="star" size={72} stroke={1.4} /></motion.div>
        <h1 className="h-display text-5xl font-bold">404</h1><p className="mt-2 text-2xl font-bold">{t('nf.title')}</p><p className="mt-1 text-muted">{t('nf.sub')}</p>
        <Link to="/" className="btn btn-primary mt-8">{t('nf.back')}</Link>
      </div>
    </div>
  );
}
