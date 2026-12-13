import { create } from 'zustand';
import type { Health } from './types';
import { LiveApi } from './live';
import { useSettings } from '@/app/settings';

export type EngineKind = 'checking' | 'live' | 'preview' | 'offline';
interface S { kind: EngineKind; api: LiveApi | null; health?: Health; init: () => Promise<void> }

export const useEngine = create<S>((set) => ({
  kind: 'checking', api: null,
  init: async () => {
    const { engineMode, apiBase } = useSettings.getState();
    if (engineMode === 'demo') return set({ kind: 'preview', api: null, health: undefined });
    const live = new LiveApi(apiBase);
    set({ kind: 'checking' });
    try { set({ kind: 'live', api: live, health: await live.health() }); }
    catch { set(engineMode === 'live' ? { kind: 'offline', api: live, health: undefined } : { kind: 'preview', api: null, health: undefined }); }
  },
}));
