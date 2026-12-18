/**
 * Coins, the gift box, weekly challenges and the daily shop.
 * Skipped when no local Supabase is running.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GIFT_TIERS, REROLL_COST, SHOP_ITEMS, SHOP_SLOTS } from '@airspace/core';
import { runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('coins, gift box, challenges and shop (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };
  const today = () => new Date().toISOString().slice(0, 10);
  const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
  const give = (pilot: string, coins: number, ref: string) =>
    env.db.query(`insert into public.coin_ledger (pilot, amount, reason, ref) values ($1, $2, 'gift', $3)`, [pilot, coins, ref]);

  const setShopTesting = (on: boolean) => env.db.query(`insert into public.game_settings (key, value) values ('shop_open_for_testing', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify(on)]);
  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
    await setShopTesting(false);
  });
  afterAll(async () => {
    await setShopTesting(true);
    await env.db.query(`delete from public.game_settings where key = 'challenges_any_week'`);
    await env.db.end();
  });

  it('keeps the shop catalogue, gift tiers and swap price in step with the app', async () => {
    const rows = (await env.db.query('select id, kind, value, label, price from public.shop_items order by id')).rows;
    expect(rows).toEqual([...SHOP_ITEMS].sort((a, b) => a.id.localeCompare(b.id)).map(({ id, kind, value, label, price }) => ({ id, kind, value, label, price })));
    const tiers = (await env.db.query<{ c: number }>('select public.gift_tier_coins(t) as c from generate_series(1, 7) t order by t')).rows.map((r) => r.c);
    expect(tiers).toEqual([...GIFT_TIERS]);
    expect(REROLL_COST).toBe(40);
  });

  it('pays the gift box once a Zulu day, walks the 7-day track and forgives one missed day', async () => {
    const p = await env.newPilot();
    const first = await p.client.rpc('claim_gift');
    expect(first.error).toBeNull();
    expect(first.data).toMatchObject({ claimed_today: true, tier: 1, balance: GIFT_TIERS[0] });
    expect((await p.client.rpc('claim_gift')).error?.message).toMatch(/already open/);

    // Day 6 was two days ago (one day missed): today is day 7, the big one.
    await env.db.query('delete from public.gift_claims where pilot = $1', [p.id]);
    await env.db.query('delete from public.coin_ledger where pilot = $1', [p.id]);
    await env.db.query(`insert into public.gift_claims (pilot, day, tier, coins) values ($1, $2, 6, 10)`, [p.id, daysAgo(2)]);
    const box = (await p.client.rpc('gift_box')).data;
    expect(box).toMatchObject({ claimed_today: false, tier: 7, missed_one: true });
    expect((await p.client.rpc('claim_gift')).data).toMatchObject({ tier: 7, balance: GIFT_TIERS[6] });

    // Two missed days start the track again.
    const q = await env.newPilot();
    await env.db.query(`insert into public.gift_claims (pilot, day, tier, coins) values ($1, $2, 4, 5)`, [q.id, daysAgo(3)]);
    expect((await q.client.rpc('gift_box')).data.tier).toBe(1);
    // Pilots can't write gift rows or coins themselves.
    expect((await q.client.from('gift_claims').insert({ pilot: q.id, day: today(), tier: 7, coins: 30 })).error).not.toBeNull();
    expect((await q.client.from('coin_ledger').insert({ pilot: q.id, amount: 9999, reason: 'gift', ref: 'x' })).error).not.toBeNull();
  });

  it('deals three different challenges a week, pays a finished one once, and charges for the second swap', async () => {
    await env.db.query(`insert into public.game_settings (key, value) values ('challenges_any_week', 'true') on conflict (key) do update set value = 'true'`);
    const p = await env.newPilot();
    const week = (await p.client.rpc('my_challenges')).data as { slot: number; template: string; metric: string; target: number; progress: number; claimed: boolean; reroll_cost: number; coins: number }[];
    expect(week.map((c) => c.slot)).toEqual([1, 2, 3]);
    expect(new Set(week.map((c) => c.template)).size).toBe(3);
    expect(week[0]!.reroll_cost).toBe(0);
    // Same three on a second look.
    expect(((await p.client.rpc('my_challenges')).data as typeof week).map((c) => c.template)).toEqual(week.map((c) => c.template));

    // Not done yet.
    expect((await p.client.rpc('claim_challenge', { p_slot: 1 })).error?.message).toMatch(/Not done/);

    // Force an easy one into slot 1, fly, and collect.
    await env.db.query(`update public.pilot_challenges set template = 'flights-1' where pilot = $1 and slot = 1`, [p.id]);
    await env.db.query(`update public.pilot_challenges set template = case slot when 2 then 'airports-3' else 'crew-1' end where pilot = $1 and slot > 1`, [p.id]);
    await env.upload(p, 'cybw-circuits.gpx');
    await runUntilEmpty(deps);
    const after = (await p.client.rpc('my_challenges')).data as typeof week;
    expect(after[0]).toMatchObject({ template: 'flights-1', progress: 1, target: 1 });
    expect((await p.client.rpc('claim_challenge', { p_slot: 1 })).data).toBe(20);
    expect((await p.client.rpc('claim_challenge', { p_slot: 1 })).error?.message).toMatch(/Already/);
    expect((await p.client.rpc('reroll_challenge', { p_slot: 1 })).error?.message).toMatch(/already collected/);

    // First swap free, second costs 40: 20 coins isn't enough.
    expect((await p.client.rpc('reroll_challenge', { p_slot: 2 })).error).toBeNull();
    const swapped = (await p.client.rpc('my_challenges')).data as typeof week;
    expect(swapped[1]!.template).not.toBe('airports-3');
    expect(new Set(swapped.map((c) => c.template)).size).toBe(3);
    expect(swapped[0]!.reroll_cost).toBe(40);
    expect((await p.client.rpc('reroll_challenge', { p_slot: 2 })).error?.message).toMatch(/Not enough coins/);
    await give(p.id, 100, 'test-topup');
    expect((await p.client.rpc('reroll_challenge', { p_slot: 2 })).error).toBeNull();
    expect((await p.client.rpc('my_coins')).data).toBe(20 + 100 - 40);
  });

  it('shows the same six items to everyone today, sells only those, and guards emblems', async () => {
    const p = await env.newPilot();
    const q = await env.newPilot();
    const shop = (await p.client.rpc('shop_today')).data as { id: string; kind: string; value: string; price: number; owned: boolean }[];
    expect(shop.length).toBe(Object.values(SHOP_SLOTS).reduce((a, b) => a + b, 0));
    expect(((await q.client.rpc('shop_today')).data as typeof shop).map((i) => i.id)).toEqual(shop.map((i) => i.id));
    const glyph = shop.find((i) => i.kind === 'glyph')!;
    const notToday = SHOP_ITEMS.find((i) => !shop.some((s) => s.id === i.id))!;

    // Can't wear it before buying it.
    const { data: me } = await p.client.from('profiles').select('emblem').eq('id', p.id).single();
    const base = me!.emblem ?? { shape: 'hex', color: '#1C5CFF', glyph: 'plane' };
    expect((await p.client.from('profiles').update({ emblem: { ...base, glyph: glyph.value } }).eq('id', p.id)).error?.message).toMatch(/shop first/);

    expect((await p.client.rpc('buy_item', { p_item: glyph.id })).error?.message).toMatch(/Not enough coins/);
    await give(p.id, 1000, 'test-topup');
    expect((await p.client.rpc('buy_item', { p_item: notToday.id })).error?.message).toMatch(/isn't in today/);
    expect((await p.client.rpc('buy_item', { p_item: glyph.id })).data).toBe(1000 - glyph.price);
    expect((await p.client.rpc('buy_item', { p_item: glyph.id })).error?.message).toMatch(/already have/);
    expect((await p.client.from('profiles').update({ emblem: { ...base, glyph: glyph.value, finish: 'flat' } }).eq('id', p.id)).error).toBeNull();
    // A finish not owned is refused; an unknown key is refused.
    expect((await p.client.from('profiles').update({ emblem: { ...base, glyph: glyph.value, finish: 'gold' } }).eq('id', p.id)).error).not.toBeNull();
    expect((await p.client.from('profiles').update({ emblem: { ...base, url: 'x' } }).eq('id', p.id)).error).not.toBeNull();
    // Every shop aircraft, the newest included, needs buying first.
    for (const g of ['fighter', 'trijet', 'quadjet', 'quadprop', 'gyroplane'].filter((v) => v !== glyph.value)) {
      expect((await q.client.from('profiles').update({ emblem: { ...base, glyph: g } }).eq('id', q.id)).error?.message, g).toMatch(/shop first/);
    }
    // Someone else still can't wear it.
    expect((await q.client.from('profiles').update({ emblem: { ...base, glyph: glyph.value } }).eq('id', q.id)).error?.message).toMatch(/shop first/);
    expect((await p.client.from('pilot_items').insert({ pilot: q.id, item: glyph.id })).error).not.toBeNull();
  });

  it('while we test, every shop item is free to wear and nothing can be bought', async () => {
    const p = await env.newPilot();
    const { data: me } = await p.client.from('profiles').select('emblem').eq('id', p.id).single();
    const base = me!.emblem ?? { shape: 'hex', color: '#1C5CFF', glyph: 'plane' };
    try {
      await setShopTesting(true);
      expect((await p.client.rpc('shop_open_for_testing')).data).toBe(true);
      expect((await p.client.from('profiles').update({ emblem: { ...base, glyph: 'quadjet', finish: 'gold' } }).eq('id', p.id)).error).toBeNull();
      const today = ((await p.client.rpc('shop_today')).data as { id: string }[])[0]!;
      await give(p.id, 5000, 'test-topup-testing');
      expect((await p.client.rpc('buy_item', { p_item: today.id })).error?.message).toMatch(/free to wear/);
      expect((await env.db.query(`select count(*)::int as n from public.coin_ledger where pilot = $1 and reason = 'shop'`, [p.id])).rows[0].n).toBe(0);
    } finally {
      await setShopTesting(false);
    }
    // Switched off, the usual rule is back for the next change.
    expect((await p.client.rpc('shop_open_for_testing')).data).toBe(false);
    // And what was worn for free is taken off at once (shape and colour kept, they were free).
    const { data: after } = await p.client.from('profiles').select('emblem').eq('id', p.id).single();
    expect(after!.emblem).toMatchObject({ shape: base.shape, color: base.color, glyph: 'plane', finish: 'flat' });
    expect((await p.client.from('profiles').update({ emblem: { ...base, glyph: 'trijet' } }).eq('id', p.id)).error?.message).toMatch(/shop first/);
  });
});
