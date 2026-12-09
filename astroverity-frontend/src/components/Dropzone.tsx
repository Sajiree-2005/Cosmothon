import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import Icon from './Icon';
import { ACCEPT, loadImage } from '@/engine/imageIO';
import { computeStretch, planesToImageData, imageDataToBlob } from '@/engine/png';
import { fmtBytes } from '@/lib/utils';
import { useT } from '@/i18n';

const OK = /\.(fits?|fts|png|jpe?g|webp|tiff?)$/i;
export const MAX_FILES = 60;

export function useThumb(file: File) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let dead = false, u: string | undefined;
    (async () => {
      try {
        const im = await loadImage(file, 220);
        const blob = await imageDataToBlob(planesToImageData(im.planes, im.w, im.h, computeStretch(im.planes, im.linear)));
        if (!dead) { u = URL.createObjectURL(blob); setUrl(u); }
      } catch { /* preview optional */ }
    })();
    return () => { dead = true; if (u) URL.revokeObjectURL(u); };
  }, [file]);
  return url;
}

function FileRow({ file, onRemove, label }: { file: File; onRemove: () => void; label: string }) {
  const thumb = useThumb(file);
  return (
    <motion.li layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="glass-2 flex items-center gap-3 p-2 pr-3">
      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-black/40">{thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" /> : <div className="skeleton h-full w-full" />}</div>
      <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{file.name}</p><p className="text-xs text-muted">{fmtBytes(file.size)}</p></div>
      <button className="rounded-full p-2 text-muted hover:text-bad" onClick={onRemove} aria-label={`${label} ${file.name}`}><Icon name="x" size={18} /></button>
    </motion.li>
  );
}

export default function Dropzone({ files, setFiles, onSample, disabled }: { files: File[]; setFiles: (f: File[]) => void; onSample: () => void; disabled?: boolean }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string>();
  const add = useCallback((list: FileList | File[]) => {
    const arr = [...list]; const good = arr.filter((f) => OK.test(f.name) || f.type.startsWith('image/'));
    setErr(good.length < arr.length ? `${arr.length - good.length} file(s) skipped: unsupported type.` : undefined);
    const merged = [...files, ...good].slice(0, MAX_FILES);
    setFiles(merged);
  }, [files, setFiles]);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => { if (disabled) return; const fs = [...(e.clipboardData?.files ?? [])]; if (fs.length) add(fs); };
    document.addEventListener('paste', onPaste); return () => document.removeEventListener('paste', onPaste);
  }, [add, disabled]);
  return (
    <div>
      <motion.div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) add(e.dataTransfer.files); }}
        animate={{ scale: over ? 1.015 : 1, borderColor: over ? 'rgba(110,231,249,.9)' : 'rgba(160,180,255,.28)' }}
        className="glass relative flex min-h-[15rem] flex-col items-center justify-center gap-3 overflow-hidden border-2 border-dashed p-6 text-center"
      >
        <motion.div animate={{ y: [0, -8, 0] }} transition={{ repeat: Infinity, duration: 3.2, ease: 'easeInOut' }} className="grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-brand/25 to-brand2/25 text-brand"><Icon name="upload" size={32} /></motion.div>
        <div><p className="h-display text-2xl font-bold">{t('studio.drop')}</p><p className="text-muted">{t('studio.drop2')} · {t('studio.formats')}</p></div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button className="btn btn-primary" onClick={() => input.current?.click()} disabled={disabled}><Icon name="folder" size={18} />{t('studio.drop2')}</button>
          <button className="btn btn-ghost" onClick={onSample} disabled={disabled}><Icon name="star" size={18} />{t('studio.sample')}</button>
        </div>
        <p className="text-xs text-muted">{t('studio.paste')}</p>
        <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" aria-label={t('studio.drop')} onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ''; }} />
      </motion.div>
      {err && <p role="alert" className="mt-2 text-sm text-warn">{err}</p>}
      {files.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between"><h3 className="font-semibold">{t('studio.files')} ({files.length})</h3><button className="text-sm text-muted underline hover:text-ink" onClick={() => setFiles([])} disabled={disabled}>{t('studio.clear')}</button></div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {files.map((f, i) => <FileRow key={`${f.name}-${f.size}-${i}`} file={f} label={t('studio.remove')} onRemove={() => setFiles(files.filter((_, j) => j !== i))} />)}
          </ul>
        </div>
      )}
    </div>
  );
}
