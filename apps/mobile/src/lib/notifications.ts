/**
 * The bell's unread count and the unread-messages count (the dot on Feed's
 * Messages button and the map wheel), from one light check (`bell_status`):
 * when the app opens, every minute while it's open, and whenever a screen asks
 * (refreshBell). Pushes for messages and follow requests are separate and
 * opt-in (lib/push.ts); this check never sends anything.
 */
import { useEffect, useState } from 'react';
import { showBadge } from './push';
import { supabase } from './supabase';

interface Status { notifications: number; messages: number }

let status: Status = { notifications: 0, messages: 0 };
const listeners = new Set<(s: Status) => void>();
export async function refreshBell(): Promise<void> {
  const { data, error } = await supabase.rpc('bell_status');
  if (error || !data) return;
  const s = data as Status;
  if (s.notifications === status.notifications && s.messages === status.messages) return;
  status = { notifications: s.notifications, messages: s.messages };
  // The Home Screen icon's badge matches the bell (where the device allows it).
  showBadge(status.notifications);
  for (const l of listeners) l(status);
}

function useStatus(): Status {
  const [s, setS] = useState(status);
  useEffect(() => {
    listeners.add(setS);
    setS(status);
    return () => { listeners.delete(setS); };
  }, []);
  return s;
}

/** Unread notifications (the bell). */
export const useBellCount = (): number => useStatus().notifications;
/** Unread messages (dots on the Messages button and the map wheel). */
export const useUnreadMessages = (): number => useStatus().messages;

/** Keeps everything fresh while the app is open. */
export function useBellPolling(): void {
  useEffect(() => {
    // Each check also tells senders their messages reached this phone ("Delivered").
    const tick = () => { refreshBell(); supabase.rpc('messages_delivered').then(() => {}, () => {}); };
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
}
