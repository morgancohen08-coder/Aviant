/**
 * Milestone rewards: the server's list matches the app's, locked rewards
 * can't be worn, and only equip_reward can set them.
 * Skipped when no local Supabase is running.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REWARDS, rewardRule } from '@airspace/core';
import { runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('milestone rewards (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };

  beforeAll(async () => { await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`); });
  afterAll(async () => { await env.db.end(); });

  it('keeps the same reward list as the app', async () => {
    const rows = (await env.db.query<{ id: string; kind: string; milestone: string; stat: string; threshold: string }>('select * from public.rewards order by id')).rows;
    const app = REWARDS.map((r) => ({ id: r.id, kind: r.kind, milestone: r.milestone, ...rewardRule(r.milestone) })).sort((a, b) => a.id.localeCompare(b.id));
    expect(rows.map((r) => ({ id: r.id, kind: r.kind, milestone: r.milestone, stat: r.stat, threshold: Number(r.threshold) }))).toEqual(app);
  });

  it('lets a pilot wear only what they have unlocked, and only through equip_reward', async () => {
    const pilot = await env.newPilot();
    expect((await pilot.client.rpc('equip_reward', { p_title: 'aviator', p_frame: null })).error?.message).toMatch(/locked/);
    const direct = await pilot.client.from('profiles').update({ title_id: 'captain' }).eq('id', pilot.id);
    expect(direct.error).not.toBeNull();

    await env.upload(pilot, 'cybw-circuits.gpx');
    await runUntilEmpty(deps);
    const p = (await pilot.client.rpc('my_progress')).data;
    expect(p.hours).toBeGreaterThan(0);
    expect(p.days_flown).toBe(1);

    expect((await pilot.client.rpc('equip_reward', { p_title: 'aviator', p_frame: null })).error).toBeNull();
    expect((await pilot.client.rpc('equip_reward', { p_title: 'captain', p_frame: null })).error?.message).toMatch(/locked/);
    expect((await pilot.client.rpc('equip_reward', { p_title: 'bronze-wings', p_frame: null })).error?.message).toMatch(/locked/);
    const { data: me } = await pilot.client.from('profiles').select('title_id, frame_id').eq('id', pilot.id).single();
    expect(me).toEqual({ title_id: 'aviator', frame_id: null });
  });
});
