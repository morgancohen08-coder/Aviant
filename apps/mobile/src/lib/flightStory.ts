/** The share card for one flight: its hex shape and counts, never the route, time of day or registration. */
import type { Emblem } from '@airspace/core';
import type { Story } from '../components/StoryCard';
import { supabase } from './supabase';

export interface FlightStoryData {
  flight: { started_at: string | null };
  cells: { cell: string; new: boolean; taken: boolean }[];
  airports: { new: boolean }[];
}

export function flightStory(data: FlightStoryData, pilot: { name: string; emblem: Emblem }): Story {
  const n = data.cells.length, fresh = data.cells.filter((x) => x.new).length, taken = data.cells.filter((x) => x.taken).length;
  const month = data.flight.started_at ? new Date(data.flight.started_at).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  return {
    kind: 'flight',
    kicker: fresh > 0 ? `New ground · ${month}` : `Back in the air · ${month}`,
    headline: `${n} hexes`,
    subtitle: fresh > 0 ? `${fresh} never flown before` : 'Familiar sky, still counts',
    stats: [{ label: 'new hexes', value: String(fresh) }, { label: 'taken', value: String(taken) }, { label: 'new airports', value: String(data.airports.filter((a) => a.new).length) }],
    cells: data.cells.map((x) => ({ cell: x.cell, tone: x.taken ? 'taken' : x.new ? 'new' : 'known' })),
    pilot,
  };
}

/** Fetches one of your flights (owner only, on the server) and builds its card. */
export async function loadFlightStory(id: string, pilot: { name: string; emblem: Emblem }): Promise<Story> {
  const { data, error } = await supabase.rpc('my_flight_reveal', { p_flight: id });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Flight not found.');
  return flightStory(data as FlightStoryData, pilot);
}
