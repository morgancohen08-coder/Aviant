import { gameConfig, regionCells } from '@airspace/core';
import type pg from 'pg';
import { cellToBigint } from './process-flight.ts';

/** Write the configured regions, their hexes and crown settings to the database. Idempotent. */
/** `testingMode` (npm run try only): club members count from the start, so testers see club maps for older flights. */
export async function syncRegions(db: pg.Pool, opts: { testingMode?: boolean } = {}): Promise<void> {
  const client = await db.connect();
  try {
    await client.query('begin');
    const ids = gameConfig.regions.areas.map((r) => r.id);
    await client.query('delete from public.regions where not (id = any($1::text[]))', [ids]);
    for (const r of gameConfig.regions.areas) {
      await client.query(
        `insert into public.regions (id, name) values ($1, $2)
         on conflict (id) do update set name = excluded.name, updated_at = now()`, [r.id, r.name]);
      await client.query('delete from public.region_cells where region_id = $1', [r.id]);
      await client.query(
        'insert into public.region_cells (region_id, cell) select $1, unnest($2::bigint[])',
        [r.id, regionCells(r).map(cellToBigint)]);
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
