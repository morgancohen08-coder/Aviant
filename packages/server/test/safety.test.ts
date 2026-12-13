/**
 * Names other pilots see: filter, reports, blocks, suspension (App Store guideline 1.2).
 * Skipped when no local Supabase is running.
 */
import { createHash } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();
const seed = (id: string) => createHash('md5').update(id).digest('hex');

describe.runIf(cfg)('safety (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  afterAll(async () => { await env.db.end(); });

  it('refuses offensive pilot and club names, with a plain message, but not innocent ones', async () => {
    const p = await env.newPilot();
    for (const bad of ['Sh1t Pilot', 'NAZI air', 'aviant official']) {
      const { error } = await p.client.from('profiles').update({ display_name: bad }).eq('id', p.id);
      expect(error?.message, bad).toMatch(/isn't allowed on Aviant/);
    }
    for (const fine of ['Dick Rutan', 'Cockpit Kings', 'Scunthorpe Flyer']) {
      const { error } = await p.client.from('profiles').update({ display_name: fine }).eq('id', p.id);
      expect(error, fine).toBeNull();
    }
    const club = await p.client.rpc('create_team', { p_name: 'Fuckit Flyers' });
    expect(club.error?.message).toMatch(/isn't allowed/);
  });

  it('lets a pilot report another pilot or a club, but not themselves', async () => {
    const a = await env.newPilot();
    const b = await env.newPilot();
    await b.client.from('profiles').update({ display_name: 'Rude Name' }).eq('id', b.id);
    const clubName = `Report Club ${Math.random().toString(36).slice(2, 7)}`;
    expect((await b.client.rpc('create_team', { p_name: clubName })).error).toBeNull();

    expect((await a.client.rpc('report_content', { p_kind: 'pilot', p_ref: seed(b.id), p_reason: 'name', p_note: 'offensive' })).error).toBeNull();
    expect((await a.client.rpc('report_content', { p_kind: 'club', p_ref: clubName, p_reason: 'name' })).error).toBeNull();
    expect((await a.client.rpc('report_content', { p_kind: 'pilot', p_ref: seed(a.id), p_reason: 'name' })).error?.message).toMatch(/yourself/);
    expect((await a.client.rpc('report_content', { p_kind: 'pilot', p_ref: 'nope', p_reason: 'name' })).error?.message).toMatch(/couldn't find/);

    const rows = (await env.db.query('select * from public.reports where reporter = $1 order by id', [a.id])).rows;
    expect(rows.map((r) => [r.reason, r.shown_name])).toEqual([['name', 'Rude Name'], ['name', clubName]]);
    // Pilots can't read reports, their own or anyone's.
    expect((await a.client.from('reports').select('*')).data ?? []).toEqual([]);
  });

  it('blocks privately and can undo it', async () => {
    const a = await env.newPilot();
    const b = await env.newPilot();
    await b.client.from('profiles').update({ display_name: 'Blocked Bob' }).eq('id', b.id);
    expect((await a.client.rpc('block_pilot', { p_seed: seed(b.id) })).error).toBeNull();
    expect((await a.client.rpc('my_blocks')).data).toMatchObject([{ seed: seed(b.id), display_name: 'Blocked Bob' }]);
    expect((await b.client.rpc('my_blocks')).data).toEqual([]); // b isn't told
    expect((await a.client.rpc('block_pilot', { p_seed: seed(a.id) })).error?.message).toMatch(/yourself/);
    await a.client.rpc('block_pilot', { p_seed: seed(b.id), p_block: false });
    expect((await a.client.rpc('my_blocks')).data).toEqual([]);
  });

  it('a suspended pilot is taken off the boards and cannot opt back in', async () => {
    const p = await env.newPilot();
    await p.client.from('profiles').update({ competitive_opt_in: true }).eq('id', p.id);
    await env.db.query('update public.profiles set suspended_at = now() where id = $1', [p.id]);
    const after = (await env.db.query('select competitive_opt_in from public.profiles where id = $1', [p.id])).rows[0];
    expect(after.competitive_opt_in).toBe(false);
    const { error } = await p.client.from('profiles').update({ competitive_opt_in: true }).eq('id', p.id);
    expect(error?.message).toMatch(/can't join the competitive map/);
    // Other settings still save.
    expect((await p.client.from('profiles').update({ display_name: 'Still Me' }).eq('id', p.id)).error).toBeNull();
  });
});
