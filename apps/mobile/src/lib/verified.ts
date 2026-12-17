/**
 * Verified flights only (Morgan, 17 Dec): while ADS-B checking is on, a flight
 * counts for ranked, club and the boards only when ADS-B confirmed it. Others
 * stay on the pilot's personal map, drawn with a grey route, with the reason.
 * A flight ADS-B showed somewhere else is deleted by the server; its reason is
 * kept in adsb_rejections for the red X page (/rejected/[id]).
 */
import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { N_, t } from './i18n';
import { adsbReasonText } from './trackErrors';

export interface Unverified { why: string }

const COUNTS = N_('Only flights ADS-B confirms count for ranked, club and the boards.');

/** Why this flight of mine is personal map only, or null when it counts (or isn't mine). */
export async function unverifiedReason(flightId: string, myId: string | undefined): Promise<Unverified | null> {
  const [{ data: on }, { data: f }, { data: checks }] = await Promise.all([
    supabase.rpc('adsb_required'),
    supabase.from('flights').select('owner, registration').eq('id', flightId).maybeSingle(),
    supabase.from('adsb_checks').select('result, reason').eq('flight_id', flightId).order('checked_at', { ascending: false }).limit(1),
  ]);
  const flight = f as { owner: string; registration: string | null } | null;
  if (!on || !flight || flight.owner !== myId) return null;
  const check = (checks as { result: string; reason: string | null }[] | null)?.[0];
  if (check?.result === 'pass') return null;
  const why = !flight.registration
    ? t("No registration was added, so ADS-B couldn't confirm this flight.")
    : check?.reason ? adsbReasonText(check.reason) : t("The ADS-B check hasn't finished yet.");
  return { why: `${t('Personal map only.')} ${why} ${t(COUNTS)}` };
}

export function useUnverified(flightId: string | undefined, myId: string | undefined): Unverified | null {
  const [u, setU] = useState<Unverified | null>(null);
  useEffect(() => {
    if (!flightId || !myId) return;
    unverifiedReason(flightId, myId).then(setU, () => setU(null));
  }, [flightId, myId]);
  return u;
}
