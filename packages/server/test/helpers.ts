import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseTrackFile, validateTrack, type AdsbProvider, type TrackPoint } from '@airspace/core';
import pg from 'pg';
import { supabaseStorage } from '../src/index.ts';

export const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'samples');
export const sample = (name: string) => readFileSync(join(SAMPLES, name));

/** Local Supabase connection details from `supabase status`, or null if it isn't running. */
export function localSupabase(): { url: string; anonKey: string; serviceKey: string; dbUrl: string } | null {
  try {
    const env = execSync('npx supabase status -o env', { cwd: join(import.meta.dirname, '..', '..', '..'), stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, DO_NOT_TRACK: '1' } }).toString();
    const get = (k: string) => env.match(new RegExp(`^${k}="?([^"\\n]+)"?$`, 'm'))?.[1];
    const url = get('API_URL'), anonKey = get('ANON_KEY'), serviceKey = get('SERVICE_ROLE_KEY'), dbUrl = get('DB_URL');
    return url && anonKey && serviceKey && dbUrl ? { url, anonKey, serviceKey, dbUrl } : null;
  } catch {
    return null;
  }
}

export function makeEnv(cfg: NonNullable<ReturnType<typeof localSupabase>>) {
  const db = new pg.Pool({ connectionString: cfg.dbUrl, max: 4 });
  const storage = supabaseStorage(cfg.url, cfg.serviceKey);
  let n = 0;
  /** Create a confirmed user and return a client signed in as them. */
  async function newPilot(): Promise<{ id: string; client: SupabaseClient }> {
    const email = `pilot${Date.now()}${n++}@example.test`;
    const password = 'test-password-123';
    const { data, error } = await storage.client.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    const client = createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const signIn = await client.auth.signInWithPassword({ email, password });
    if (signIn.error) throw signIn.error;
    return { id: data.user.id, client };
  }
  /** Upload as the pilot and submit, like the app will. */
  async function upload(pilot: { id: string; client: SupabaseClient }, file: string, registration?: string, cls?: string) {
    const path = `${pilot.id}/${crypto.randomUUID()}-${file}`;
    const up = await pilot.client.storage.from('tracks').upload(path, sample(file));
    if (up.error) throw up.error;
    const { data, error } = await pilot.client.rpc('submit_flight', { p_file_path: path, p_registration: registration ?? null, ...(cls ? { p_class: cls } : {}) });
    if (error) throw error;
    return { flightId: data as string, path };
  }
  return { db, storage, newPilot, upload };
}

/** ADS-B stand-in: serves positions derived from sample files, per registration. */
export class FakeAdsb implements AdsbProvider {
  readonly name = 'fake';
  calls = 0;
  constructor(private readonly byReg: Record<string, string | 'error'>, readonly historyDays?: number) {}
  async fetchTrack(registration: string, fromMs: number, toMs: number): Promise<TrackPoint[] | null> {
    this.calls++;
    const src = this.byReg[registration];
    if (src === 'error') throw new Error('provider unavailable');
    if (!src) return null;
    const track = validateTrack(parseTrackFile(sample(src)), { now: Date.parse('2026-12-12T00:00:00Z') });
    let pts = track.segments.filter((s) => s.airborne).flatMap((s) => s.points);
    // A source recorded on another day stands in for "this aircraft flew that
    // other flight at the requested time": shift it into the window.
    if (pts[pts.length - 1]!.t < fromMs || pts[0]!.t > toMs) {
      const shift = fromMs + 15 * 60_000 - pts[0]!.t;
      pts = pts.map((p) => ({ ...p, t: p.t + shift }));
    }
    return pts
      .filter((p, i) => i % 5 === 0 && p.t >= fromMs && p.t <= toMs)
      .map((p) => ({ ...p, lat: p.lat + 0.0008 }));
  }
}

/**
 * A month no other test run uses (ranked holders are global per month), in the
 * past so hold time is complete. Samples dated November 2026 are moved into it.
 */
const usedSeasons = new Set<string>();
export function isolatedSeason() {
  // Picked from about 10,000 past months, never twice in one process, so tests
  // running side by side (and data left from earlier local runs) rarely meet.
  let season: string;
  do {
    const year = 1100 + Math.floor(Math.random() * 900);
    season = `${year}-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}`;
  } while (usedSeasons.has(season));
  usedSeasons.add(season);
  return {
    season,
    /** A sample's text with its November 2026 dates moved into this month (optionally to another day/hour). */
    move: (file: string, day?: number, hour?: number) => {
      let text = readFileSync(join(SAMPLES, file), 'utf8');
      if (day !== undefined) text = text.replace(/2026-11-\d\dT(\d\d):/g, (_m, h) => `2026-11-${String(day).padStart(2, '0')}T${hour !== undefined ? String(hour).padStart(2, '0') : h}:`);
      return text.replaceAll('2026-11-', `${season}-`);
    },
    now: () => Date.parse(`${season}-28T23:00:00Z`),
  };
}

/** Upload text as a pilot's track file and submit it. */
export async function uploadText(pilot: { id: string; client: SupabaseClient }, text: string, cls?: string) {
  const path = `${pilot.id}/${crypto.randomUUID()}-moved.gpx`;
  const up = await pilot.client.storage.from('tracks').upload(path, new TextEncoder().encode(text));
  if (up.error) throw up.error;
  const { data, error } = await pilot.client.rpc('submit_flight', { p_file_path: path, ...(cls ? { p_class: cls } : {}) });
  if (error) throw error;
  return data as string;
}
