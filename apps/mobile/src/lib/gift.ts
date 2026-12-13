/**
 * Whether today's gift box is still closed: shown as a quiet dot on the
 * Challenges tab. Checked when the app comes to the front; never a
 * notification (principle 2).
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { supabase } from './supabase';

let ready = false;
const subs = new Set<() => void>();
const set = (v: boolean) => { if (v !== ready) { ready = v; subs.forEach((f) => f()); } };

export async function refreshGift() {
  const { data } = await supabase.rpc('gift_box');
  if (data) set(!(data as { claimed_today: boolean }).claimed_today);
}

export function useGiftReady() {
  useEffect(() => {
    refreshGift();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refreshGift(); });
    return () => sub.remove();
  }, []);
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => ready, () => ready);
}
