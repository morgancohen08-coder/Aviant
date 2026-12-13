/**
 * Auto appearance: light while the sun is up at your home airport, dark once
 * it's dark there (civil twilight counts as day). The airport's position is
 * kept on this device so the app opens in the right scheme; with no home
 * airport set, Auto follows the phone's own light/dark setting.
 */
import { isDaylight } from '@airspace/core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { supabase } from './supabase';

const KEY = 'aviant.home-spot.v1';
interface Spot { lat: number; lon: number; ident: string }

function read(): Spot | null {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null');
    return v && Number.isFinite(v.lat) && Number.isFinite(v.lon) ? v : null;
  } catch { return null; }
}
let spot = read();
const listeners = new Set<() => void>();
function setSpot(s: Spot | null) {
  if (s?.ident === spot?.ident && s?.lat === spot?.lat) return;
  spot = s;
  try { if (s) globalThis.localStorage?.setItem(KEY, JSON.stringify(s)); else globalThis.localStorage?.removeItem(KEY); } catch { /* blocked storage */ }
  listeners.forEach((l) => l());
}

/** Look up the signed-in pilot's home airport and remember where it is. */
export async function syncHomeSpot() {
  const { data: p } = await supabase.from('profiles').select('home_airport').maybeSingle();
  const ident = p?.home_airport?.trim().toUpperCase();
  if (!ident) { setSpot(null); return; }
  const { data: a } = await supabase.from('airports').select('ident, lat, lon').eq('ident', ident).maybeSingle();
  setSpot(a ? { ident: a.ident, lat: a.lat, lon: a.lon } : null);
}

export const useHomeSpot = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => spot, () => spot);

/** 'light' or 'dark' by the sun at home, or null when there's no home airport. Rechecked every minute. */
export function useSunScheme(): 'light' | 'dark' | null {
  const home = useHomeSpot();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  if (!home) return null;
  return isDaylight(new Date(now), home.lat, home.lon) ? 'light' : 'dark';
}
