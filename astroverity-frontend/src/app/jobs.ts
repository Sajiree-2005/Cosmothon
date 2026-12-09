import { create } from 'zustand';
import type { JobMode, JobOptions, JobStatus } from '@/api/types';
import { useEngine } from '@/api/engine';
import { saveRecord, makeThumb } from '@/api/library';
import { sceneState } from '@/three/sceneState';
import { sleep } from '@/lib/utils';

interface JobsState {
  phase: 'idle' | 'running' | 'done' | 'failed';
  status?: JobStatus; lastId?: string; error?: string; engineKind?: 'demo' | 'live';
  start: (files: File[], mode: JobMode, options: JobOptions) => Promise<string | undefined>;
  cancel: () => Promise<void>;
  reset: () => void;
}
let token = 0;

export const useJobs = create<JobsState>((set, get) => ({
  phase: 'idle',
  reset: () => { token++; sceneState.mode = 'calm'; sceneState.cleanTarget = 0; sceneState.progress = 0; set({ phase: 'idle', status: undefined, error: undefined, lastId: undefined }); },
  cancel: async () => {
    const id = get().status?.id; token++;
    if (id) await useEngine.getState().api.cancel(id);
    sceneState.mode = 'calm'; sceneState.progress = 0;
    set({ phase: 'idle', status: undefined });
  },
  start: async (files, mode, options) => {
    const my = ++token;
    const api = useEngine.getState().api;
    set({ phase: 'running', error: undefined, status: undefined, engineKind: api.kind });
    sceneState.mode = 'processing'; sceneState.cleanTarget = 0; sceneState.progress = 0;
    try {
      const { id } = await api.createJob(files, mode, options);
      for (;;) {
        await sleep(api.kind === 'demo' ? 120 : 700);
        if (my !== token) return undefined;
        const st = await api.getJob(id);
        sceneState.progress = st.progress;
        set({ status: st });
        if (st.status === 'failed') throw new Error(st.error ?? 'The job failed.');
        if (st.status === 'done' && st.result) {
          const r = st.result;
          const thumb = r.blobs?.after ? await makeThumb(r.blobs.after) : undefined;
          await saveRecord({
            id, createdAt: Date.now(), name: files[0]?.name ?? 'Untitled', mode, engine: r.engine, fileCount: files.length, thumb,
            result: { ...r, ...(r.blobs ? { beforeUrl: undefined, afterUrl: undefined, provenanceUrl: undefined, uncertaintyUrl: undefined, backgroundUrl: undefined, fitsUrl: undefined } : {}) },
          });
          sceneState.mode = 'done'; sceneState.cleanTarget = 1; sceneState.progress = 1;
          set({ phase: 'done', lastId: id });
          return id;
        }
      }
    } catch (e) {
      if (my !== token) return undefined;
      sceneState.mode = 'calm';
      set({ phase: 'failed', error: e instanceof Error ? e.message : String(e) });
      return undefined;
    }
  },
}));
