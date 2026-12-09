import { en, type Key } from './en';
import { hi } from './hi';
import { useSettings } from '@/app/settings';

export type { Key };
export const LANGS = [{ id: 'en', label: 'English' }, { id: 'hi', label: 'हिन्दी' }] as const;
const dict: Record<string, Partial<Record<Key, string>>> = { en, hi };

export function translate(lang: string, key: Key): string {
  return dict[lang]?.[key] ?? en[key];
}
export function useT() {
  const lang = useSettings((s) => s.lang);
  return (key: Key) => translate(lang, key);
}
