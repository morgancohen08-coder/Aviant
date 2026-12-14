/**
 * Home airport picker search: codes that start with the query come first,
 * bigger airports before smaller, nearer before farther, OurAirports' local
 * codes after real ones, duplicates never. Skipped without local Supabase.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('search_airports (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const P = `Q${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`;
  const rows = [
    [`${P}S`, 'Tiny Strip', 'small_airport', 51.2, -114.4],
    [`${P}F`, 'Far Big Field', 'large_airport', 45.0, -75.0],
    [`${P}N`, 'Near Big Field', 'large_airport', 51.0, -114.0],
    [`${P}M`, 'Middle Field', 'medium_airport', 51.1, -114.3],
    [`CA-${P}`, 'Unlisted Strip', 'small_airport', 51.1, -114.4],
    [`${P}D`, '(Duplicate) Near Big Field', 'large_airport', 51.0, -114.0],
  ] as const;
  afterAll(async () => {
    await env.db.query(`delete from public.airports where ident = any($1)`, [rows.map((r) => r[0])]);
    await env.db.end();
  });

  it('ranks by code prefix, size and distance, and leaves out duplicates', async () => {
    for (const [ident, name, type, lat, lon] of rows) {
      await env.db.query(`insert into public.airports (ident, name, type, country, municipality, lat, lon) values ($1, $2, $3, 'CA', 'Testville', $4, $5) on conflict (ident) do nothing`, [ident, name, type, lat, lon]);
    }
    const p = await env.newPilot();
    const search = async (q: string, extra: Record<string, unknown> = {}) =>
      ((await p.client.rpc('search_airports', { p_query: q, p_limit: 20, ...extra })).data as { ident: string }[]).map((r) => r.ident);
    expect(await search(P.toLowerCase())).toEqual([`${P}N`, `${P}F`, `${P}M`, `${P}S`]);
    // Nearer to another point, the far big field comes first.
    expect((await search(P, { p_lat: 45, p_lon: -75 }))[0]).toBe(`${P}F`);
    // An exact code wins; a made-up one finds nothing; a name finds its airport.
    expect((await search(`${P}S`))[0]).toBe(`${P}S`);
    expect(await search(`${P}ZZZ9`)).toEqual([]);
    expect(await search('unlisted strip')).toContain(`CA-${P}`);
    expect(await search('')).toEqual([]);
  });
});
