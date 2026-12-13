import { en, type Key } from './en';
import { hi } from './hi';
import { useSettings, type Lang } from '@/app/settings';

export type { Key };
export const LANGS: { id: Lang; label: string }[] = [{ id: 'en', label: 'English' }, { id: 'hi', label: 'हिन्दी' }];
const dict: Record<string, Partial<Record<Key, string>>> = { en, hi };
export const translate = (lang: string, k: Key) => dict[lang]?.[k] ?? en[k];
export const useT = () => { const l = useSettings((s) => s.lang); return (k: Key) => translate(l, k); };
