/**
 * Pilot emblems and the progress numbers behind milestones.
 * Skipped when no local Supabase is running.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALL_GLYPHS, EMBLEM_COLORS, EMBLEM_GLYPHS, EMBLEM_SHAPES } from '@airspace/core';
import { runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('emblems and progress (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };

  beforeAll(async () => { await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`); });
  afterAll(async () => { await env.db.end(); });

  it('gives every new pilot a valid emblem and accepts only choices the app offers', async () => {
    const pilot = await env.newPilot();
    const { data: me } = await pilot.client.from('profiles').select('emblem').eq('id', pilot.id).single();
    expect(EMBLEM_SHAPES).toContain(me!.emblem.shape);
    expect(EMBLEM_COLORS).toContain(me!.emblem.color);
    expect(EMBLEM_GLYPHS).toContain(me!.emblem.glyph);

    // Every option the app offers is accepted by the database (they must not drift apart).
    for (const shape of EMBLEM_SHAPES) for (const color of EMBLEM_COLORS) {
      const glyph = EMBLEM_GLYPHS[(shape.length + color.charCodeAt(2)) % EMBLEM_GLYPHS.length];
      const res = await env.db.query<{ ok: boolean }>('select public.valid_emblem($1::jsonb) as ok', [JSON.stringify({ shape, color, glyph })]);
      expect(res.rows[0]!.ok).toBe(true);
    }
    // Every aircraft (free and shop) is a valid symbol in the database.
    for (const glyph of ALL_GLYPHS) {
      const res = await env.db.query<{ ok: boolean }>('select public.valid_emblem($1::jsonb) as ok', [JSON.stringify({ shape: 'hex', color: '#1C5CFF', glyph })]);
      expect(res.rows[0]!.ok, glyph).toBe(true);
    }
    // A new free aircraft can be worn without buying anything.
    const free = await pilot.client.from('profiles').update({ emblem: { shape: 'hex', color: '#1C5CFF', glyph: 'ultralight' } }).eq('id', pilot.id);
    expect(free.error).toBeNull();
    const ok = await pilot.client.from('profiles').update({ emblem: { shape: 'shield', color: '#8A3FFC', glyph: 'initials' } }).eq('id', pilot.id);
    expect(ok.error).toBeNull();

    for (const bad of [
      { shape: 'skull', color: '#8A3FFC', glyph: 'plane' },
      { shape: 'hex', color: '#123456', glyph: 'plane' },
      { shape: 'hex', color: '#8A3FFC', glyph: 'plane', url: 'https://example.com/x.png' },
      'plane',
    ]) {
      const res = await pilot.client.from('profiles').update({ emblem: bad }).eq('id', pilot.id);
      expect(res.error, JSON.stringify(bad)).not.toBeNull();
    }
  });

  it('counts a pilot’s own progress, and only theirs', async () => {
    const pilot = await env.newPilot();
    const empty = (await pilot.client.rpc('my_progress')).data;
    expect(empty).toMatchObject({ flights: 0, hexes: 0, airports: 0, months_flown: 0, km: 0, in_club: false });

    await env.upload(pilot, 'cybw-circuits.gpx');
    await runUntilEmpty(deps);
    const p = (await pilot.client.rpc('my_progress')).data;
    expect(p.flights).toBe(1);
    expect(p.hexes).toBeGreaterThan(0);
    expect(p.airports).toBeGreaterThanOrEqual(1);
    expect(p.months_flown).toBe(1);

    const other = await env.newPilot();
    expect((await other.client.rpc('my_progress')).data.flights).toBe(0);
  });
});
