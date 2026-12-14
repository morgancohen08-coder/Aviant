/**
 * The bell's unread count, shared by the bell buttons and the Feed tab's dot.
 * Checked when the app opens, every minute while it's open, and whenever a
 * screen asks (refreshBell). In the app only: nothing is ever pushed.
 */
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

let count = 0;
const listeners = new Set<(n: number) => void>();

export async function refreshBell(): Promise<void> {
  const { data, error } = await supabase.rpc('unread_notifications');
  if (error || typeof data !== 'number') return;
  if (data !== count) { count = data; for (const l of listeners) l(count); }
}

/** The unread count; the first user starts the minute-by-minute check. */
export function useBellCount(): number {
  const [n, setN] = useState(count);
  useEffect(() => {
    listeners.add(setN);
    setN(count);
    return () => { listeners.delete(setN); };
  }, []);
  return n;
}

/** Keeps the count fresh while the tabs are mounted. */
export function useBellPolling(): void {
  useEffect(() => {
    // Each check also tells senders their messages reached this phone ("Delivered").
    const tick = () => { refreshBell(); supabase.rpc('messages_delivered').then(() => {}, () => {}); };
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
}
