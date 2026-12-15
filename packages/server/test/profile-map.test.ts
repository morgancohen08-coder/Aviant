/**
 * A pilot's personal map on their profile (opt-in, and only for pilots who may
 * see their posts) and the bell's status check behind the in-app message
 * banner. Skipped when no local Supabase is running.
 */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, describe, expect, it } from 'vitest';
import { runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();
const md5 = (s: string) => createHash('md5').update(s).digest('hex');

describe.runIf(cfg)('profile map and bell status (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };
  afterAll(async () => { await env.db.end(); });

  async function pilot(opts: { private?: boolean } = {}) {
    const p = await env.newPilot();
    const name = `Pm${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    const up = await p.client.from('profiles').update({ discoverable: true, display_name: name, ...(opts.private === false ? { private_account: false } : {}) }).eq('id', p.id);
    if (up.error) throw up.error;
    return { ...p, seed: md5(p.id), name };
  }
  const rpc = async (c: SupabaseClient, fn: string, args: Record<string, unknown> = {}) => {
    const r = await c.rpc(fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error.message}`);
    return r.data;
  };

  it('shows the map only when shared, and only to approved followers of a private pilot', async () => {
    const owner = await pilot();
    const fan = await pilot(), stranger = await pilot();
    await env.upload(owner, 'cybw-circuits.gpx');
    await runUntilEmpty(deps);
    // Always visible to yourself.
    const mine = await rpc(owner.client, 'pilot_map', { p_seed: owner.seed }) as { shared: boolean; cells: string[]; airports: { ident: string }[] };
    expect(mine.shared).toBe(true);
    expect(mine.cells.length).toBeGreaterThan(0);
    expect(mine.airports.map((a) => a.ident)).toContain('CYBW');
    // Off by default.
    await rpc(fan.client, 'follow_pilot', { p_seed: owner.seed });
    await rpc(owner.client, 'answer_follow_request', { p_seed: fan.seed, p_accept: true });
    expect(await rpc(fan.client, 'pilot_map', { p_seed: owner.seed })).toEqual({ shared: false });
    await owner.client.from('profiles').update({ share_map: true }).eq('id', owner.id);
    const seen = await rpc(fan.client, 'pilot_map', { p_seed: owner.seed }) as { shared: boolean; cells: string[] };
    expect(seen.cells.sort()).toEqual(mine.cells.sort());
    expect(JSON.stringify(seen)).not.toMatch(/time|flight|route/);
    // Not following a private pilot: nothing.
    expect(await rpc(stranger.client, 'pilot_map', { p_seed: owner.seed })).toEqual({ shared: false });
    // A blocked pilot sees nothing either.
    await rpc(owner.client, 'block_pilot', { p_seed: fan.seed });
    expect(await rpc(fan.client, 'pilot_map', { p_seed: owner.seed })).toEqual({ shared: false });
  });

  it('gives the bell and unread-message counts in one call', async () => {
    const a = await pilot({ private: false }), b = await pilot({ private: false });
    await rpc(a.client, 'follow_pilot', { p_seed: b.seed });
    await rpc(b.client, 'follow_pilot', { p_seed: a.seed });
    await rpc(b.client, 'read_notifications');
    expect(await rpc(b.client, 'bell_status')).toEqual({ notifications: 0, messages: 0 });
    const conv = await rpc(a.client, 'open_direct', { p_seed: b.seed });
    await rpc(a.client, 'send_message', { p_conv: conv, p_body: 'Wheels up 16Z?' });
    expect(await rpc(b.client, 'bell_status')).toEqual({ notifications: 1, messages: 1 });
    await rpc(b.client, 'conversation', { p_conv: conv });
    expect(await rpc(b.client, 'bell_status')).toEqual({ notifications: 0, messages: 0 });
  });
});
