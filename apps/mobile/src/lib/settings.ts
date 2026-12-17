/**
 * App settings kept on this device: appearance (Auto, light, dark), language
 * (Auto follows the phone) and reduce motion.
 * Stored in localStorage (expo-sqlite's polyfill on phones, the browser's on web).
 */
import { useSyncExternalStore } from 'react';
import type { LangSetting } from './i18n';

export type Appearance = 'system' | 'light' | 'dark';
export interface Settings { appearance: Appearance; language: LangSetting; reduceMotion: boolean }
const KEY = 'aviant.settings.v1';
const DEFAULTS: Settings = { appearance: 'system', language: 'system', reduceMotion: false };

function read(): Settings {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    const s = raw ? { ...DEFAULTS, ...JSON.parse(raw) } as Settings : DEFAULTS;
    return {
      reduceMotion: !!s.reduceMotion,
      appearance: ['system', 'light', 'dark'].includes(s.appearance) ? s.appearance : 'system',
      language: ['system', 'en', 'fr', 'es'].includes(s.language) ? s.language : 'system',
    };
  } catch { return DEFAULTS; }
}

let current = read();
const listeners = new Set<() => void>();

export function getSettings(): Settings { return current; }
export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(current)); } catch { /* storage full or blocked: keep in memory */ }
  listeners.forEach((l) => l());
}
export function useSettings(): Settings {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getSettings, getSettings);
}
