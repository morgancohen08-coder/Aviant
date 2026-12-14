import { gameConfig, regionCells } from '@airspace/core';
import type pg from 'pg';
import { cellToBigint } from './process-flight.ts';

/** A short hash of every region and keep-out zone (and the grid), so an unchanged set isn't rewritten. */
export function regionsFingerprint(): string {
  const { areas, keepOut } = gameConfig.regions;
  const text = JSON.stringify([gameConfig.hex.resolution, areas, keepOut]);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2654435761); }
  return `${areas.length}-${(h1 >>> 0).toString(16)}${(h2 >>> 0).toString(16)}`;
}

/** Write the configured regions, their hexes and crown settings to the database. Idempotent. */
/** `testingMode` (npm run try only): club members count from the start, so testers see club maps for older flights. */
export async function syncRegions(db: pg.Pool, opts: { testingMode?: boolean } = {}): Promise<void> {
  const client = await db.connect();
  try {
    await client.query('begin');
    // Thousands of regions: skip the hexes when nothing about them changed
    // since the last start-up, and write them in a few large batches when it did.
    const { areas } = gameConfig.regions;
    const fingerprint = regionsFingerprint();
    const { rows: had } = await client.query(
      `select (select value #>> '{}' from public.game_settings where key = 'regions_fingerprint') as v,
              (select count(*)::int from public.regions) as n,
              exists (select 1 from public.region_cells) as cells`);
    if (had[0]?.v !== fingerprint || had[0]?.n !== areas.length || !had[0]?.cells) {
      const ids = areas.map((r) => r.id);
      await client.query('delete from public.regions where not (id = any($1::text[]))', [ids]);
      await client.query(
        `insert into public.regions (id, name) select * from unnest($1::text[], $2::text[])
         on conflict (id) do update set name = excluded.name, updated_at = now() where regions.name is distinct from excluded.name`,
        [ids, areas.map((r) => r.name)]);
      await client.query('delete from public.region_cells');
      const BATCH = 400;
      for (let i = 0; i < areas.length; i += BATCH) {
        const rids: string[] = [], cells: string[] = [];
        for (const r of areas.slice(i, i + BATCH)) for (const c of regionCells(r)) { rids.push(r.id); cells.push(cellToBigint(c)); }
        await client.query('insert into public.region_cells (region_id, cell) select * from unnest($1::text[], $2::bigint[])', [rids, cells]);
      }
      await client.query(
        `insert into public.game_settings (key, value) values ('regions_fingerprint', $1::jsonb)
         on conflict (key) do update set value = excluded.value`, [JSON.stringify(fingerprint)]);
    }
    for (const [key, value] of [['weekly_bonus', gameConfig.regions.weeklyBonus], ['min_contenders', gameConfig.regions.minContenders], ['club_max_members', gameConfig.clubs.maxMembers], ['club_join_next_week', gameConfig.clubs.joinEffectiveNextWeek && !opts.testingMode], ['challenges_any_week', !!opts.testingMode]] as const) {
      await client.query(
        `insert into public.game_settings (key, value) values ($1, $2::jsonb)
         on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(value)]);
    }
    await client.query('commit');
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}
