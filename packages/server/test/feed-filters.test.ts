/**
 * Feed filters: Recent (everything you may see), Near me (routes within 50 NM
 * of your home airport, only posts that show their route) and Mine; and
 * flight_post, which the reveal uses to offer a caption and photos once.
 * Skipped when no local Supabase is running.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseOurAirports } from '@airspace/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importAirports, runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv, SAMPLES } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('feed filters (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };

  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
    await importAirports(env.db, parseOurAirports(readFileSync(join(SAMPLES, 'airports/ourairports-alberta.csv'), 'utf8')));
  });
  afterAll(async () => { await env.db.end(); });

  async function pilotWithFlight() {
    const p = await env.newPilot();
    await p.client.from('profiles').update({ discoverable: true, private_account: false }).eq('id', p.id);
    const { flightId } = await env.upload(p, 'cybw-cyqf.gpx', 'C-GFLT');
    await runUntilEmpty(deps);
    return { ...p, flightId };
  }
  async function post(c: SupabaseClient, flight: string, caption: string, showMap: boolean) {
    const made = await c.rpc('create_post', { p_flight: flight, p_caption: caption, p_show_map: showMap, p_photos: 0 });
    if (made.error) throw made.error;
    const pub = await c.rpc('publish_post', { p_post: made.data, p_sizes: [] });
    if (pub.error) throw pub.error;
    return made.data as string;
  }
  const captions = async (c: SupabaseClient, scope?: string) => {
    const r = await c.rpc('feed', scope ? { p_scope: scope } : {});
    if (r.error) throw r.error;
    return (r.data as { caption: string }[]).map((p) => p.caption).sort();
  };

  it('filters the feed by recent, near my home airport and mine, never past who may see it', async () => {
    const shown = await pilotWithFlight();
    const hidden = await pilotWithFlight();
    const stranger = await pilotWithFlight();
    const me = await pilotWithFlight();
    await post(shown.client, shown.flightId, 'Route shown', true);
    await post(hidden.client, hidden.flightId, 'Route hidden', false);
    await post(stranger.client, stranger.flightId, 'Not followed', true);
    await post(me.client, me.flightId, 'My own', true);
    for (const p of [shown, hidden]) {
      const f = await me.client.rpc('follow_pilot', { p_seed: (await import('node:crypto')).createHash('md5').update(p.id).digest('hex') });
      expect(f.data).toBe('following');
    }

    expect(await captions(me.client)).toEqual(['My own', 'Route hidden', 'Route shown']);
    expect(await captions(me.client, 'all')).toEqual(['My own', 'Route hidden', 'Route shown']);
    expect(await captions(me.client, 'mine')).toEqual(['My own']);

    // No home airport: nothing is near.
    expect(await captions(me.client, 'near')).toEqual([]);
    // Springbank: the CYBW to Red Deer flights started there. A hidden route stays out.
    await me.client.from('profiles').update({ home_airport: 'CYBW' }).eq('id', me.id);
    expect(await captions(me.client, 'near')).toEqual(['My own', 'Route shown']);
    // Rednek Air, near Medicine Hat: about 190 km from the route.
    await me.client.from('profiles').update({ home_airport: 'CA-0594' }).eq('id', me.id);
    expect(await captions(me.client, 'near')).toEqual([]);
  });

  it('tells the reveal whether this flight already has my post', async () => {
    const p = await pilotWithFlight();
    expect((await p.client.rpc('flight_post', { p_flight: p.flightId })).data).toBeNull();
    // A draft (photos still uploading) doesn't count.
    const draft = await p.client.rpc('create_post', { p_flight: p.flightId, p_caption: 'Draft', p_show_map: true, p_photos: 1 });
    expect(draft.error).toBeNull();
    expect((await p.client.rpc('flight_post', { p_flight: p.flightId })).data).toBeNull();
    await p.client.rpc('delete_post', { p_post: draft.data });
    const id = await post(p.client, p.flightId, 'Posted from the reveal', true);
    expect((await p.client.rpc('flight_post', { p_flight: p.flightId })).data).toBe(id);
    // Someone else's flight: nothing, whatever exists.
    const other = await env.newPilot();
    expect((await other.client.rpc('flight_post', { p_flight: p.flightId })).data).toBeNull();
  });
});
