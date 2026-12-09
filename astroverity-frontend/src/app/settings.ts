import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'dark' | 'light' | 'system';
export type TextSize = 'normal' | 'large' | 'xlarge';
export type MotionPref = 'auto' | 'full' | 'reduced';
export type Quality3D = 'auto' | 'off' | 'low' | 'medium' | 'high';
export type Guide = 'kid' | 'explorer' | 'expert';
export type EngineMode = 'auto' | 'demo' | 'live';

interface SettingsState {
  theme: Theme; textSize: TextSize; motion: MotionPref; quality3d: Quality3D; lang: 'en' | 'hi'; guide: Guide;
  engineMode: EngineMode; apiBase: string;
  set: <K extends keyof Omit<SettingsState, 'set' | 'reset'>>(k: K, v: SettingsState[K]) => void;
  reset: () => void;
}
const defaults = {
  theme: 'dark' as Theme, textSize: 'normal' as TextSize, motion: 'auto' as MotionPref, quality3d: 'auto' as Quality3D,
  lang: 'en' as const, guide: 'explorer' as Guide,
  engineMode: ((import.meta.env.VITE_API_MODE as EngineMode) || 'auto') as EngineMode,
  apiBase: (import.meta.env.VITE_API_BASE as string) || '/api/v1',
};
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({ ...defaults, set: (k, v) => set({ [k]: v } as Partial<SettingsState>), reset: () => set({ ...defaults }) }),
    { name: 'astroverity-settings', version: 1 },
  ),
);

export function resolveTheme(t: Theme): 'dark' | 'light' {
  if (t !== 'system') return t;
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}
export function prefersReducedMotion(pref: MotionPref): boolean {
  if (pref === 'reduced') return true;
  if (pref === 'full') return false;
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
export function detectWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}
export function resolveQuality(q: Quality3D): 'off' | 'low' | 'medium' | 'high' {
  if (q !== 'auto') return q;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const small = window.innerWidth < 700;
  const cores = nav.hardwareConcurrency ?? 4;
  const mem = nav.deviceMemory ?? 4;
  if (cores <= 2 || mem <= 2) return 'low';
  if (small || cores <= 4 || mem <= 4) return 'medium';
  return 'high';
}
