/**
 * Pilot search, public profiles and follows: private by default.
 * Skipped when no local Supabase is running.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();
const md5 = async (s: string) => (await import('node:crypto')).createHash('md5').update(s).digest('hex');

describe.runIf(cfg)('search, profiles and follows (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };
  const tag = `Zq${Date.now().toString(36)}`;

  beforeAll(async () => { await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`); });
  afterAll(async () => { await env.db.end(); });

  it('finds only pilots who chose to be found, and shows no private details', async () => {
    const me = await env.newPilot();
    const shy = await env.newPilot();
    const open = await env.newPilot();
    await shy.client.from('profiles').update({ display_name: `${tag} Shy` }).eq('id', shy.id);
    await open.client.from('profiles').update({ display_name: `${tag} Open`, discoverable: true, home_airport: 'CYBW' }).eq('id', open.id);
    await env.upload(open, 'cybw-circuits.gpx', 'C-GABC');
    await runUntilEmpty(deps);

    const found = (await me.client.rpc('search_pilots', { p_query: tag })).data as { seed: string; display_name: string }[];
    expect(found.map((f) => f.display_name)).toEqual([`${tag} Open`]);
    expect(found[0]!.seed).toBe(await md5(open.id));
    expect(JSON.stringify(found)).not.toContain(open.id);
    expect((await me.client.rpc('search_pilots', { p_query: 'Z' })).data).toEqual([]);
    // LIKE wildcards are literal.
    expect((await me.client.rpc('search_pilots', { p_query: '%%' })).data).toEqual([]);

    const prof = (await me.client.rpc('pilot_profile', { p_seed: found[0]!.seed })).data;
    expect(prof.counts).toMatchObject({ flights: 1, followers: 0 });
    expect(prof.counts.hexes).toBeGreaterThan(0);
    const text = JSON.stringify(prof);
    for (const secret of ['C-GABC', 'CYBW', open.id, 'started_at', 'route', 'registration', 'home_airport']) expect(text).not.toContain(secret);

    expect((await me.client.rpc('pilot_profile', { p_seed: await md5(shy.id) })).error?.message).toMatch(/private/);
    expect((await me.client.rpc('follow_pilot', { p_seed: await md5(shy.id) })).error?.message).toMatch(/private/);
    // Tables are closed to direct reads and writes.
    expect((await me.client.from('follows').insert({ follower: me.id, followee: shy.id })).error).not.toBeNull();
  });

  it('follows, counts followers, adds a following scope to boards, and drops follows on a block', async () => {
    const me = await env.newPilot();
    const ace = await env.newPilot();
    await ace.client.from('profiles').update({ display_name: `${tag} Ace`, discoverable: true, private_account: false, competitive_opt_in: true }).eq('id', ace.id);
    await me.client.from('profiles').update({ competitive_opt_in: true }).eq('id', me.id);
    const seed = await md5(ace.id);
    expect((await me.client.rpc('follow_pilot', { p_seed: seed })).error).toBeNull();
    expect((await me.client.rpc('follow_pilot', { p_seed: seed })).error).toBeNull(); // idempotent
    expect(((await me.client.rpc('my_following')).data as { seed: string }[]).map((r) => r.seed)).toEqual([seed]);
    expect((await me.client.rpc('pilot_profile', { p_seed: seed })).data).toMatchObject({ following: true, counts: { followers: 1 } });

    await env.upload(ace, 'cybw-circuits.gpx');
    await runUntilEmpty(deps);
    const board = (await me.client.rpc('leaderboard', { p_board: 'pilots', p_category: 'new_hexes', p_period: 'all', p_scope: 'following' })).data as { name: string }[];
    expect(board.map((r) => r.name)).toEqual([`${tag} Ace`]);

    // Turning discoverable off hides them; a block removes the follow both ways.
    await ace.client.from('profiles').update({ discoverable: false }).eq('id', ace.id);
    expect((await me.client.rpc('my_following')).data).toEqual([]);
    await ace.client.from('profiles').update({ discoverable: true }).eq('id', ace.id);
    await ace.client.rpc('block_pilot', { p_seed: await md5(me.id) });
    expect((await me.client.rpc('my_following')).data).toEqual([]);
    expect((await me.client.rpc('search_pilots', { p_query: `${tag} Ace` })).data).toEqual([]);
    expect((await me.client.rpc('follow_pilot', { p_seed: seed })).error?.message).toMatch(/private/);
  });
  it('keeps a short, filtered bio, shown only on a public profile', async () => {
    const me = await env.newPilot();
    const other = await env.newPilot();
    const bio = 'Weekend flyer out of Springbank. Mountains when the wind lets me.';
    expect((await me.client.from('profiles').update({ bio }).eq('id', me.id)).error).toBeNull();
    expect((await me.client.from('profiles').update({ bio: 'Sh1t landings only' }).eq('id', me.id)).error?.message).toMatch(/bio isn't allowed/);
    expect((await me.client.from('profiles').update({ bio: 'x'.repeat(161) }).eq('id', me.id)).error).not.toBeNull();
    const seed = await md5(me.id);
    expect((await other.client.rpc('pilot_profile', { p_seed: seed })).error?.message).toMatch(/private/);
    await me.client.from('profiles').update({ discoverable: true }).eq('id', me.id);
    expect((await other.client.rpc('pilot_profile', { p_seed: seed })).data.bio).toBe(bio);
    await me.client.from('profiles').update({ discoverable: false }).eq('id', me.id);
  });
});
