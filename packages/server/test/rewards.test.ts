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

    // Titles come with explorer levels: one flight isn't level 5 yet.
    expect((await pilot.client.rpc('equip_reward', { p_title: 'aviator', p_frame: null })).error?.message).toMatch(/locked/);
    // Level 5 is 160 distinct hexes (filled in here rather than flown).
    await env.db.query(`insert into public.personal_cells (owner, cell, first_time) select $1, 600000000000000000 + g, now() from generate_series(1, 160) g on conflict do nothing`, [pilot.id]);
    expect((await pilot.client.rpc('my_progress')).data.hexes).toBeGreaterThanOrEqual(160);
    expect((await pilot.client.rpc('equip_reward', { p_title: 'aviator', p_frame: null })).error).toBeNull();
    expect((await pilot.client.rpc('equip_reward', { p_title: 'navigator', p_frame: null })).error?.message).toMatch(/locked/); // level 10
    expect((await pilot.client.rpc('equip_reward', { p_title: 'bronze-wings', p_frame: null })).error?.message).toMatch(/locked/);
    const { data: me } = await pilot.client.from('profiles').select('title_id, frame_id').eq('id', pilot.id).single();
    expect(me).toEqual({ title_id: 'aviator', frame_id: null });
  });

  it('banner colours: free ones for everyone, the rest after their milestone, only through equip_banner_colour', async () => {
    const pilot = await env.newPilot();
    const colour = (id: string | null) => pilot.client.rpc('equip_banner_colour', { p_colour: id });
    expect((await colour('colour-slate')).error).toBeNull();
    expect((await colour('colour-sunrise')).error?.message).toMatch(/locked/);
    expect((await colour('aviator')).error?.message).toMatch(/locked/); // a title isn't a colour
    expect((await pilot.client.from('profiles').update({ colour_id: 'colour-royal' }).eq('id', pilot.id)).error).not.toBeNull();
    // A free colour can't be worn as a design either.
    expect((await pilot.client.rpc('equip_reward', { p_title: null, p_frame: 'colour-sky' })).error?.message).toMatch(/locked/);

    await env.upload(pilot, 'cybw-circuits.gpx'); // first flight: Sunrise colour and Runway design
    await runUntilEmpty(deps);
    expect((await colour('colour-sunrise')).error).toBeNull();
    expect((await pilot.client.rpc('equip_reward', { p_title: null, p_frame: 'runway' })).error).toBeNull();
    const { data: me } = await pilot.client.from('profiles').select('frame_id, colour_id').eq('id', pilot.id).single();
    expect(me).toEqual({ frame_id: 'runway', colour_id: 'colour-sunrise' });
    expect((await colour(null)).error).toBeNull();
  });
});
