import { get, set, del, keys, clear } from 'idb-keyval';
import type { JobResult, JobMode } from './types';

export interface LibraryRecord {
  id: string; createdAt: number; name: string; mode: JobMode; engine: 'demo' | 'astroverity'; fileCount: number;
  thumb?: Blob; result: Omit<JobResult, 'beforeUrl' | 'afterUrl' | 'provenanceUrl' | 'uncertaintyUrl' | 'backgroundUrl' | 'fitsUrl'> & Partial<Pick<JobResult, 'beforeUrl' | 'afterUrl' | 'provenanceUrl' | 'uncertaintyUrl' | 'backgroundUrl' | 'fitsUrl' | 'reportUrl'>>;
}
const K = (id: string) => `job:${id}`;

export async function makeThumb(blob: Blob, width = 360): Promise<Blob | undefined> {
  try {
    const bmp = await createImageBitmap(blob);
    const h = Math.round((bmp.height / bmp.width) * width);
    const c = document.createElement('canvas'); c.width = width; c.height = h;
    c.getContext('2d')!.drawImage(bmp, 0, 0, width, h);
    return await new Promise((r) => c.toBlob((b) => r(b ?? undefined), 'image/jpeg', 0.82));
  } catch { return undefined; }
}
export async function saveRecord(rec: LibraryRecord) { await set(K(rec.id), rec); }
export async function loadRecord(id: string): Promise<LibraryRecord | undefined> { return get(K(id)); }
export async function listRecords(): Promise<LibraryRecord[]> {
  const ks = (await keys()).filter((k) => String(k).startsWith('job:'));
  const recs = (await Promise.all(ks.map((k) => get(k)))) as LibraryRecord[];
  return recs.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt);
}
export async function deleteRecord(id: string) { await del(K(id)); }
export async function clearLibrary() { await clear(); }
export async function storageUsage(): Promise<{ usage: number; quota: number } | null> {
  try { const e = await navigator.storage.estimate(); return { usage: e.usage ?? 0, quota: e.quota ?? 0 }; } catch { return null; }
}
/** Rebuild displayable URLs from a stored record (object URLs for blobs, remembered URLs for live results). */
export function hydrate(rec: LibraryRecord): { result: JobResult; revoke: () => void } {
  const urls: string[] = [];
  const mk = (b?: Blob) => { if (!b) return undefined; const u = URL.createObjectURL(b); urls.push(u); return u; };
  const b = rec.result.blobs ?? {};
  const r = rec.result;
  const result: JobResult = {
    ...r,
    beforeUrl: mk(b.before) ?? r.beforeUrl ?? '', afterUrl: mk(b.after) ?? r.afterUrl ?? '', provenanceUrl: mk(b.provenance) ?? r.provenanceUrl ?? '',
    uncertaintyUrl: mk(b.uncertainty) ?? r.uncertaintyUrl ?? '', backgroundUrl: mk(b.background) ?? r.backgroundUrl, fitsUrl: mk(b.fits) ?? r.fitsUrl,
  };
  return { result, revoke: () => urls.forEach((u) => URL.revokeObjectURL(u)) };
}
