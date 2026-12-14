/**
 * Flight posts: up to 4 photos and a caption on a scored flight, seen by the
 * author and their followers only; photos in a private bucket behind the same
 * rule; report, auto-hide and delete. Skipped when no local Supabase is running.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseOurAirports } from '@airspace/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importAirports, runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv, SAMPLES } from './helpers.ts';

const cfg = localSupabase();
const md5 = async (s: string) => (await import('node:crypto')).createHash('md5').update(s).digest('hex');
// A real 1x1 JPEG; the bucket only takes image/jpeg.
const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='), (c) => c.charCodeAt(0));

interface FeedPost { id: string; seed: string; caption: string; is_mine: boolean; hidden: boolean; show_map: boolean; photos: { path: string; w: number | null }[]; flight: Record<string, unknown>; route: unknown; cells: string[] | null }

describe.runIf(cfg)('flight posts (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };

  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
    await importAirports(env.db, parseOurAirports(readFileSync(join(SAMPLES, 'airports/ourairports-alberta.csv'), 'utf8')));
  });
  afterAll(async () => { await env.db.end(); });

  async function pilotWithFlight(registration = 'C-GPST') {
    const p = await env.newPilot();
    await p.client.from('profiles').update({ discoverable: true, private_account: false }).eq('id', p.id);
    const { flightId } = await env.upload(p, 'cybw-cyqf.gpx', registration);
    await runUntilEmpty(deps);
    return { ...p, flightId, seed: await md5(p.id) };
  }
  async function post(c: SupabaseClient, _author: string, flight: string, photos: number, caption = 'Smooth air over the foothills', showMap = true) {
    const made = await c.rpc('create_post', { p_flight: flight, p_caption: caption, p_show_map: showMap, p_photos: photos });
    if (made.error) throw made.error;
    const id = made.data as string;
    for (let n = 0; n < photos; n++) {
      const up = await c.storage.from('post-photos').upload(`${id}/${n}.jpg`, JPEG, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
    }
    const pub = await c.rpc('publish_post', { p_post: id, p_sizes: Array.from({ length: photos }, () => ({ w: 1440, h: 1080 })) });
    if (pub.error) throw pub.error;
    return id;
  }
  const feed = async (c: SupabaseClient, args: Record<string, unknown> = {}) => {
    const r = await c.rpc('feed', args);
    if (r.error) throw r.error;
    return r.data as FeedPost[];
  };

  it('shows a post to its author and followers only, photos included, and nothing private', async () => {
    const ann = await pilotWithFlight();
    const fan = await env.newPilot();
    const stranger = await env.newPilot();
    const id = await post(ann.client, ann.id, ann.flightId, 2);

    const mine = await feed(ann.client);
    expect(mine.map((p) => p.id)).toEqual([id]);
    expect(mine[0]).toMatchObject({ is_mine: true, caption: 'Smooth air over the foothills', show_map: true });
    expect(mine[0]!.photos.map((p) => p.w)).toEqual([1440, 1440]);
    expect(mine[0]!.cells!.length).toBeGreaterThan(0);
    expect((mine[0]!.flight.airports as string[])).toEqual(expect.arrayContaining(['CYBW']));

    // Not following: nothing, and the photos can't be read.
    expect(await feed(stranger.client)).toEqual([]);
    expect(await feed(stranger.client, { p_seed: ann.seed })).toEqual([]);
    const denied = await stranger.client.storage.from('post-photos').createSignedUrl(mine[0]!.photos[0]!.path, 60);
    expect(denied.data?.signedUrl).toBeFalsy();

    // Following: the post, and the photos.
    await fan.client.rpc('follow_pilot', { p_seed: ann.seed });
    const seen = await feed(fan.client);
    expect(seen.map((p) => p.id)).toEqual([id]);
    expect(seen[0]!.is_mine).toBe(false);
    const signed = await fan.client.storage.from('post-photos').createSignedUrl(seen[0]!.photos[0]!.path, 60);
    expect(signed.error).toBeNull();
    const text = JSON.stringify(seen);
    for (const secret of ['C-GPST', ann.id, 'registration', 'home_airport', 'started_at']) expect(text).not.toContain(secret);
    // Never the flight's time of day: only its Zulu day. (The post's own published time is shown, like any post.)
    const flown = (await env.db.query<{ t: string; e: string }>(`select to_char(started_at at time zone 'UTC', 'HH24:MI') as t, to_char(ended_at at time zone 'UTC', 'HH24:MI') as e from public.flights where id = $1`, [ann.flightId])).rows[0]!;
    expect(JSON.stringify(seen[0]!.flight)).not.toMatch(/T\d\d:/);
    for (const hhmm of [flown.t, flown.e]) expect(text).not.toContain(`T${hhmm}`);
    expect(await feed(fan.client, { p_post: id })).toHaveLength(1);

    // The same rule as profiles: undiscoverable or blocked hides the posts.
    await ann.client.from('profiles').update({ discoverable: false }).eq('id', ann.id);
    expect(await feed(fan.client)).toEqual([]);
    expect((await fan.client.storage.from('post-photos').createSignedUrl(seen[0]!.photos[0]!.path, 60)).data?.signedUrl).toBeFalsy();
    await ann.client.from('profiles').update({ discoverable: true }).eq('id', ann.id);
    expect(await feed(fan.client)).toHaveLength(1);
    await ann.client.rpc('block_pilot', { p_seed: await md5(fan.id) });
    expect(await feed(fan.client)).toEqual([]);
  });

  it('hides the map when the pilot turns it off, and refuses bad posts', async () => {
    const bo = await pilotWithFlight();
    const fan = await env.newPilot();
    await fan.client.rpc('follow_pilot', { p_seed: bo.seed });
    const id = await post(bo.client, bo.id, bo.flightId, 0, 'Just numbers', false);
    const [p] = await feed(fan.client);
    expect(p).toMatchObject({ id, show_map: false, route: null, cells: null, photos: [] });
    expect(p!.flight.airports).toBeNull();
    expect(p!.flight.hexes).toBeGreaterThan(0);

    const c = bo.client;
    expect((await c.rpc('create_post', { p_flight: bo.flightId, p_caption: 'again', p_show_map: true, p_photos: 0 })).error?.message).toMatch(/already posted/);
    expect((await c.rpc('create_post', { p_flight: bo.flightId, p_caption: '', p_show_map: true, p_photos: 5 })).error?.message).toMatch(/up to 4/);
    // Someone else's flight.
    const other = await pilotWithFlight('C-GOTH');
    expect((await c.rpc('create_post', { p_flight: other.flightId, p_caption: '', p_show_map: true, p_photos: 0 })).error?.message).toMatch(/scored/);
    // The word filter.
    expect((await other.client.rpc('create_post', { p_flight: other.flightId, p_caption: 'what a sh1t day', p_show_map: true, p_photos: 0 })).error?.message).toMatch(/caption isn't allowed/);
    // Photos: only into your own unpublished post, only the numbered slots, only JPEG.
    const draft = (await other.client.rpc('create_post', { p_flight: other.flightId, p_caption: 'Two photos', p_show_map: true, p_photos: 2 })).data as string;
    const bucket = other.client.storage.from('post-photos');
    expect((await bucket.upload(`${draft}/2.jpg`, JPEG, { contentType: 'image/jpeg' })).error).not.toBeNull();
    expect((await bucket.upload(`${draft}/0.png`, JPEG, { contentType: 'image/png' })).error).not.toBeNull();
    expect((await c.storage.from('post-photos').upload(`${draft}/0.jpg`, JPEG, { contentType: 'image/jpeg' })).error).not.toBeNull();
    expect((await bucket.upload(`${draft}/0.jpg`, JPEG, { contentType: 'image/jpeg' })).error).toBeNull();
    // Publishing waits for every photo.
    expect((await other.client.rpc('publish_post', { p_post: draft })).error?.message).toMatch(/didn't finish/);
    expect((await feed(other.client))).toEqual([]);
    expect((await bucket.upload(`${draft}/1.jpg`, JPEG, { contentType: 'image/jpeg' })).error).toBeNull();
    expect((await other.client.rpc('publish_post', { p_post: draft })).error).toBeNull();
    // Published: no more uploads into it.
    expect((await bucket.upload(`${draft}/1.jpg`, JPEG, { contentType: 'image/jpeg', upsert: true })).error).not.toBeNull();
    // Tables are closed to direct reads and writes.
    expect((await c.from('posts').select('*')).data).toEqual([]);
    expect((await c.from('posts').insert({ author: bo.id, flight_id: bo.flightId })).error).not.toBeNull();
  });

  it('edits and deletes your own post, and the photos go with it', async () => {
    const cy = await pilotWithFlight();
    const id = await post(cy.client, cy.id, cy.flightId, 1);
    expect((await cy.client.rpc('edit_post', { p_post: id, p_caption: 'Edited', p_show_map: false })).error).toBeNull();
    expect((await feed(cy.client))[0]).toMatchObject({ caption: 'Edited', show_map: false });
    const someone = await env.newPilot();
    expect((await someone.client.rpc('delete_post', { p_post: id })).error?.message).toMatch(/couldn't find/);
    expect((await cy.client.rpc('delete_post', { p_post: id })).error).toBeNull();
    expect(await feed(cy.client)).toEqual([]);
    await runUntilEmpty(deps);
    const left = await env.db.query(`select 1 from storage.objects where bucket_id = 'post-photos' and name like $1`, [`${id}/%`]);
    expect(left.rowCount).toBe(0);
    // The flight can be posted again.
    expect(await post(cy.client, cy.id, cy.flightId, 0)).toBeTruthy();
    // Deleting the flight takes the post with it.
    await cy.client.from('flights').delete().eq('id', cy.flightId);
    expect(await feed(cy.client)).toEqual([]);
  });

  it('takes reports, and hides a post three pilots report until the operator looks', async () => {
    const dee = await pilotWithFlight();
    const id = await post(dee.client, dee.id, dee.flightId, 0, 'Look at this');
    const fans = [await env.newPilot(), await env.newPilot(), await env.newPilot(), await env.newPilot()];
    for (const f of fans) await f.client.rpc('follow_pilot', { p_seed: dee.seed });
    const stranger = await env.newPilot();
    expect((await stranger.client.rpc('report_content', { p_kind: 'post', p_ref: id, p_reason: 'post' })).error?.message).toMatch(/couldn't find/);
    expect((await dee.client.rpc('report_content', { p_kind: 'post', p_ref: id, p_reason: 'post' })).error?.message).toMatch(/yourself/);
    for (const f of fans.slice(0, 2)) expect((await f.client.rpc('report_content', { p_kind: 'post', p_ref: id, p_reason: 'post', p_note: 'spam' })).error).toBeNull();
    expect(await feed(fans[3]!.client)).toHaveLength(1);
    await fans[2]!.client.rpc('report_content', { p_kind: 'post', p_ref: id, p_reason: 'post' });
    expect(await feed(fans[3]!.client)).toEqual([]);
    // The author still sees it, marked hidden.
    expect((await feed(dee.client))[0]).toMatchObject({ id, hidden: true });
    const r = await env.db.query(`select reason, target_pilot, shown_name from public.reports where target_post = $1`, [id]);
    expect(r.rowCount).toBe(3);
    expect(r.rows[0]).toMatchObject({ reason: 'post', target_pilot: dee.id });
    expect(r.rows[0].shown_name).toContain('Look at this');
  });

  it('lets a crew member post the shared flight too', async () => {
    const pic = await pilotWithFlight();
    const crew = await env.newPilot();
    const code = (await pic.client.rpc('create_crew_invite', { p_flight: pic.flightId })).data as string;
    expect((await crew.client.rpc('accept_crew_invite', { p_code: code })).error).toBeNull();
    await runUntilEmpty(deps);
    const id = await post(crew.client, crew.id, pic.flightId, 0, 'Right seat today');
    expect((await feed(crew.client)).map((p) => p.id)).toEqual([id]);
    expect(((await crew.client.rpc('postable_flights')).data as unknown[]).length).toBe(0);
    expect(((await pic.client.rpc('postable_flights')).data as { id: string }[]).map((f) => f.id)).toEqual([pic.flightId]);
  });
});
