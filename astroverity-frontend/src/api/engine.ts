import { create } from 'zustand';
import type { Api, Health } from './types';
import { LiveApi } from './live';
import { MockApi } from './mock';
import { useSettings } from '@/app/settings';

export type EngineKind = 'checking' | 'live' | 'demo' | 'offline';
interface EngineState { kind: EngineKind; api: Api; health?: Health; init: () => Promise<void> }
const mock = new MockApi();

export const useEngine = create<EngineState>((set) => ({
  kind: 'checking', api: mock,
  init: async () => {
    const { engineMode, apiBase } = useSettings.getState();
    if (engineMode === 'demo') return set({ kind: 'demo', api: mock, health: undefined });
    const live = new LiveApi(apiBase);
    set({ kind: 'checking' });
    try {
      const health = await live.health();
      set({ kind: 'live', api: live, health });
    } catch {
      if (engineMode === 'live') set({ kind: 'offline', api: live, health: undefined });
      else set({ kind: 'demo', api: mock, health: undefined });
    }
  },
}));
