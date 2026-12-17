/**
 * Upload limits: a signed-in account can't fill storage or the scoring queue
 * in a loop. The real limits (60 an hour, 300 and 500 MB a day) are in
 * game_settings; this test lowers them while it runs.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('upload limits (local Supabase)', () => {
  let env: ReturnType<typeof makeEnv>;
  const set = (key: string, value: number) =>
    env.db.query(`insert into public.game_settings (key, value) values ($1, to_jsonb($2::int)) on conflict (key) do update set value = excluded.value`, [key, value]);

  beforeAll(async () => {
    env = makeEnv(cfg!);
    await set('uploads_per_hour', 3);
  });
  afterAll(async () => {
    await set('uploads_per_hour', 60);
    await set('upload_mb_per_day', 500);
    await env.db.end();
  });

  it('ships with generous defaults', async () => {
    const { rows } = await env.db.query(`select key, value #>> '{}' as v from public.game_settings where key in ('uploads_per_day', 'upload_mb_per_day')`);
    expect(Object.fromEntries(rows.map((r) => [r.key, Number(r.v)]))).toEqual({ uploads_per_day: 300, upload_mb_per_day: 500 });
  });

  it('refuses track files past the hourly count', async () => {
    const a = await env.newPilot();
    for (let i = 0; i < 3; i++) {
      const up = await a.client.storage.from('tracks').upload(`${a.id}/f${i}.gpx`, 'x');
      expect(up.error).toBeNull();
    }
    const over = await a.client.storage.from('tracks').upload(`${a.id}/f3.gpx`, 'x');
    expect(over.error).toBeTruthy();
    // Another pilot isn't affected.
    const b = await env.newPilot();
    expect((await b.client.storage.from('tracks').upload(`${b.id}/f0.gpx`, 'x')).error).toBeNull();
  });

  it('refuses track files past the daily size', async () => {
    await set('upload_mb_per_day', 1);
    const a = await env.newPilot();
    const big = new Uint8Array(1_100_000);
    expect((await a.client.storage.from('tracks').upload(`${a.id}/big.gpx`, big)).error).toBeNull();
    expect((await a.client.storage.from('tracks').upload(`${a.id}/small.gpx`, 'x')).error).toBeTruthy();
    await set('upload_mb_per_day', 500);
  });

  it('refuses scoring jobs past the hourly count, with a plain message', async () => {
    const a = await env.newPilot();
    for (let i = 0; i < 3; i++) {
      const { error } = await a.client.rpc('submit_flight', { p_file_path: `${a.id}/s${i}.gpx` });
      expect(error).toBeNull();
    }
    const { error } = await a.client.rpc('submit_flight', { p_file_path: `${a.id}/s3.gpx` });
    expect(error?.message).toMatch(/a lot of uploads/);
    await env.db.query(`delete from public.flights where owner = $1`, [a.id]);
  });
});
