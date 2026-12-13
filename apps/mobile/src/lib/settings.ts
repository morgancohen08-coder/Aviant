/**
 * App settings kept on this device: appearance (system, light, dark) and colour theme.
 * Stored in localStorage (expo-sqlite's polyfill on phones, the browser's on web).
 */
import { useSyncExternalStore } from 'react';
import { THEMES, type ThemeId } from '../theme';

export type Appearance = 'system' | 'light' | 'dark';
export interface Settings { appearance: Appearance; theme: ThemeId; reduceMotion: boolean }
const KEY = 'aviant.settings.v1';
const DEFAULTS: Settings = { appearance: 'system', theme: 'sky', reduceMotion: false };

function read(): Settings {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    const s = raw ? { ...DEFAULTS, ...JSON.parse(raw) } as Settings : DEFAULTS;
    return { ...s, theme: THEMES[s.theme] ? s.theme : 'sky', appearance: ['system', 'light', 'dark'].includes(s.appearance) ? s.appearance : 'system' };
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
