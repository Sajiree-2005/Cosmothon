import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'dark' | 'light' | 'system';
export type TextSize = 'normal' | 'large' | 'xlarge';
export type MotionPref = 'auto' | 'full' | 'reduced';
export type Quality = 'auto' | 'off' | 'low' | 'medium' | 'high';
export type Guide = 'kid' | 'explorer' | 'expert';
export type EngineMode = 'auto' | 'demo' | 'live';
export type Lang = 'en' | 'hi';

interface State {
  theme: Theme; textSize: TextSize; motion: MotionPref; quality: Quality; lang: Lang; guide: Guide; cursor: boolean; engineMode: EngineMode; apiBase: string;
  set: <K extends keyof Omit<State, 'set' | 'reset'>>(k: K, v: State[K]) => void;
  reset: () => void;
}
const defaults = {
  theme: 'dark' as Theme, textSize: 'normal' as TextSize, motion: 'auto' as MotionPref, quality: 'auto' as Quality, lang: 'en' as Lang, guide: 'explorer' as Guide, cursor: true,
  engineMode: ((import.meta.env.VITE_API_MODE as EngineMode) || 'demo') as EngineMode,
  apiBase: (import.meta.env.VITE_API_BASE as string) || '/api/v1',
};
export const useSettings = create<State>()(persist((set) => ({ ...defaults, set: (k, v) => set({ [k]: v } as Partial<State>), reset: () => set({ ...defaults }) }), { name: 'astroverity-settings', version: 2 }));

export const resolveTheme = (t: Theme): 'dark' | 'light' => (t !== 'system' ? t : matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
export const reducedMotion = (m: MotionPref) => (m === 'reduced' ? true : m === 'full' ? false : matchMedia('(prefers-reduced-motion: reduce)').matches);
export function resolveQuality(q: Quality): 'off' | 'low' | 'medium' | 'high' {
  if (q !== 'auto') return q;
  const n = navigator as Navigator & { deviceMemory?: number };
  const cores = n.hardwareConcurrency ?? 4, mem = n.deviceMemory ?? 4;
  if (cores <= 2 || mem <= 2) return 'low';
  if (innerWidth < 760 || cores <= 4 || mem <= 4) return 'medium';
  return 'high';
}
