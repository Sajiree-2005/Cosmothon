import { motion } from 'motion/react';
import Icon, { type IconName } from './Icon';
import type { JobStatus } from '@/api/types';
import { STAGE_TEXT } from '@/content/stages';
import { useSettings } from '@/app/settings';

export default function StageTimeline({ status }: { status?: JobStatus }) {
  const guide = useSettings((s) => s.guide);
  const stages = status?.stages ?? [];
  const pct = Math.round((status?.progress ?? 0) * 100);
  return (
    <div className="glass p-5 sm:p-7" aria-live="polite">
      <div className="mb-5 flex items-center gap-5">
        <div className="relative grid h-20 w-20 shrink-0 place-items-center">
          <svg viewBox="0 0 80 80" className="absolute inset-0 -rotate-90"><circle cx="40" cy="40" r="34" fill="none" stroke="var(--line)" strokeWidth="6" /><motion.circle cx="40" cy="40" r="34" fill="none" stroke="url(#g)" strokeWidth="6" strokeLinecap="round" strokeDasharray={213.6} animate={{ strokeDashoffset: 213.6 * (1 - pct / 100) }} transition={{ duration: 0.5 }} /><defs><linearGradient id="g"><stop offset="0" stopColor="#6ee7f9" /><stop offset="1" stopColor="#a78bfa" /></linearGradient></defs></svg>
          <span className="text-lg font-bold tabular-nums">{pct}%</span>
        </div>
        <div><p className="h-display text-2xl font-bold">{status ? STAGE_TEXT[status.stage].title : '…'}</p><p className="text-muted">{status ? STAGE_TEXT[status.stage][guide] : ''}</p></div>
      </div>
      <ol className="grid gap-2 sm:grid-cols-2">
        {stages.map((s) => {
          const info = STAGE_TEXT[s.id];
          const running = s.status === 'running', done = s.status === 'done', skipped = s.status === 'skipped';
          return (
            <motion.li key={s.id} layout className={`glass-2 flex items-start gap-3 p-3 ${skipped ? 'opacity-50' : ''}`} animate={{ scale: running ? 1.02 : 1, borderColor: running ? 'rgba(110,231,249,.8)' : 'rgba(160,180,255,.16)' }}>
              <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full ${done ? 'bg-good/20 text-good' : running ? 'bg-brand/20 text-brand' : 'bg-white/5 text-muted'}`}>
                {done ? <Icon name="check" size={18} /> : running ? <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1.4, ease: 'linear' }} className="block"><Icon name={info.icon as IconName} size={18} /></motion.span> : <Icon name={info.icon as IconName} size={18} />}
              </span>
              <div className="min-w-0"><p className="font-semibold leading-tight">{info.title}{skipped && <span className="ml-2 text-xs font-normal text-muted">(skipped)</span>}</p>{(running || skipped) && <p className="mt-1 text-xs text-muted">{skipped && s.note ? s.note : info[guide]}</p>}</div>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}
