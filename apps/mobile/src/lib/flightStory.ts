/** The share card for one flight: the route flown over its hexes, and its counts; never a map, time of day or registration. */
import type { Emblem } from '@airspace/core';
import type { Story } from '../components/StoryCard';
import { supabase } from './supabase';
import { textToH3 } from './hexes';
import { locale, t, tn } from './i18n';

export interface FlightStoryData {
  flight: { started_at: string | null; airborne_km?: number | null; airborne_sec?: number | null };
  route?: { coordinates: [number, number][][] } | null;
  cells: { cell: string; new: boolean; taken: boolean }[];
  airports: { new: boolean }[];
}

export function flightStory(data: FlightStoryData, pilot: { name: string; emblem: Emblem }): Story {
  const n = data.cells.length, fresh = data.cells.filter((x) => x.new).length, taken = data.cells.filter((x) => x.taken).length;
  const month = data.flight.started_at ? new Date(data.flight.started_at).toLocaleString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  const nm = data.flight.airborne_km ? Math.round(data.flight.airborne_km / 1.852) : null;
  const sec = data.flight.airborne_sec ?? 0;
  const aloft = sec ? t('{h} h {min} min aloft', { h: Math.floor(sec / 3600), min: String(Math.round((sec % 3600) / 60)).padStart(2, '0') }) : '';
  return {
    kind: 'flight',
    kicker: fresh > 0 ? t('New ground · {month}', { month }) : t('Back in the air · {month}', { month }),
    // The route leads the card; distance is the headline, hex counts sit at the bottom.
    headline: nm !== null ? `${nm} NM` : tn(n, '{n} hex', '{n} hexes'),
    subtitle: aloft || (fresh > 0 ? tn(fresh, '{n} hex never flown before', '{n} hexes never flown before') : t('Familiar sky, still counts')),
    stats: [{ label: t('hexes'), value: String(n) }, { label: t('new hexes'), value: String(fresh) }, taken > 0 ? { label: t('taken'), value: String(taken) } : { label: t('new airports'), value: String(data.airports.filter((a) => a.new).length) }],
    // The server sends cells as bigint text; cards draw H3 strings.
    cells: data.cells.map((x) => ({ cell: textToH3(x.cell), tone: x.taken ? 'taken' : x.new ? 'new' : 'known' })),
    route: data.route?.coordinates ?? undefined,
    pilot,
  };
}

/** Fetches one of your flights (owner only, on the server) and builds its card. */
export async function loadFlightStory(id: string, pilot: { name: string; emblem: Emblem }): Promise<Story> {
  const { data, error } = await supabase.rpc('my_flight_reveal', { p_flight: id });
  if (error) throw new Error(error.message);
  if (!data) throw new Error(t('Flight not found.'));
  return flightStory(data as FlightStoryData, pilot);
}
