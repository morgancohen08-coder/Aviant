-- Coins, weekly challenges, the gift box and the daily shop. All cosmetic:
-- coins buy emblem extras and challenge refreshes, never points or standings.
-- Pilots never write these tables directly; every change goes through the
-- functions below, which check the rules and lock the pilot's wallet.

-- The wallet: every coin in or out is a row. One row per (pilot, reason, ref),
-- so a claim can never pay twice.
create table public.coin_ledger (
  id bigserial primary key,
  pilot uuid not null references public.profiles (id) on delete cascade,
  amount integer not null,
  reason text not null check (reason in ('gift', 'challenge', 'reroll', 'shop')),
  ref text not null,
  created_at timestamptz not null default now(),
  unique (pilot, reason, ref)
);
alter table public.coin_ledger enable row level security;
create policy "own coins" on public.coin_ledger for select using (pilot = auth.uid());
grant select on public.coin_ledger to authenticated;

create function public.coin_balance(p_pilot uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0)::integer from public.coin_ledger where pilot = p_pilot;
$$;
revoke execute on function public.coin_balance(uuid) from public, anon, authenticated;

create function public.my_coins() returns integer
language sql stable security definer set search_path = '' as $$ select public.coin_balance(auth.uid()); $$;

-- Serialises spending and claiming for one pilot.
create function public.lock_wallet(p_pilot uuid) returns void
language sql volatile set search_path = '' as $$ select pg_advisory_xact_lock(hashtext('wallet:' || p_pilot::text)); $$;
revoke execute on function public.lock_wallet(uuid) from public, anon, authenticated;

-- ── Gift box ────────────────────────────────────────────────────────────
-- Open the app on consecutive Zulu days to walk a 7-day track; tier 7 pays
-- the most, then it starts again. One missed day is forgiven. Nothing here
-- is about flying (principle 1); there are no notifications (principle 2).
create table public.gift_claims (
  pilot uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  tier smallint not null check (tier between 1 and 7),
  coins integer not null,
  primary key (pilot, day)
);
alter table public.gift_claims enable row level security;
create policy "own gifts" on public.gift_claims for select using (pilot = auth.uid());
grant select on public.gift_claims to authenticated;

create function public.gift_tier_coins(p_tier int) returns integer
language sql immutable set search_path = '' as $$
  select (array[5, 5, 10, 5, 5, 10, 30])[p_tier];
$$;

create function public.gift_box(p_today date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'UTC')::date);
  v_last public.gift_claims;
  v_next int;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into v_last from public.gift_claims where pilot = auth.uid() and day <= v_today order by day desc limit 1;
  if v_last.day = v_today then
    v_next := v_last.tier;
  elsif v_last.day is null or v_today - v_last.day > 2 then
    v_next := 1;
  else
    v_next := v_last.tier % 7 + 1;
  end if;
  return jsonb_build_object(
    'claimed_today', v_last.day = v_today,
    'tier', v_next,
    'missed_one', v_last.day is not null and v_today - v_last.day = 2,
    'coins', (select array_agg(public.gift_tier_coins(t) order by t) from generate_series(1, 7) t),
    'balance', public.coin_balance(auth.uid()));
end $$;

create function public.claim_gift() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'UTC')::date;
  v_state jsonb;
  v_tier int;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform public.lock_wallet(auth.uid());
  v_state := public.gift_box(v_today);
  if (v_state ->> 'claimed_today')::boolean then raise exception 'Today''s gift is already open. Come back tomorrow (Zulu).'; end if;
  v_tier := (v_state ->> 'tier')::int;
  insert into public.gift_claims (pilot, day, tier, coins) values (auth.uid(), v_today, v_tier, public.gift_tier_coins(v_tier));
  insert into public.coin_ledger (pilot, amount, reason, ref) values (auth.uid(), public.gift_tier_coins(v_tier), 'gift', v_today::text);
  return public.gift_box(v_today);
end $$;

-- ── Weekly challenges ───────────────────────────────────────────────────
-- Three a week (Monday 00:00Z), picked for each pilot. Progress counts only
-- this week's scored flights and resets with the week.
create table public.challenge_templates (
  id text primary key,
  metric text not null check (metric in ('new_hexes', 'new_airports', 'airports', 'flights', 'days', 'regions', 'crew', 'distance_nm')),
  target integer not null check (target > 0),
  coins integer not null check (coins > 0),
  title text not null
);
alter table public.challenge_templates enable row level security;
create policy "templates are public" on public.challenge_templates for select using (true);
grant select on public.challenge_templates to authenticated;

insert into public.challenge_templates (id, metric, target, coins, title) values
  ('new-hexes-10', 'new_hexes', 10, 30, 'Fly over 10 hexes you''ve never flown'),
  ('new-hexes-30', 'new_hexes', 30, 50, 'Fly over 30 hexes you''ve never flown'),
  ('new-airport-1', 'new_airports', 1, 50, 'Collect a new airport stamp'),
  ('airports-2', 'airports', 2, 30, 'Land or depart at 2 different airports'),
  ('airports-3', 'airports', 3, 45, 'Land or depart at 3 different airports'),
  ('flights-1', 'flights', 1, 20, 'Upload a flight'),
  ('flights-2', 'flights', 2, 35, 'Upload 2 flights'),
  ('days-2', 'days', 2, 35, 'Fly on 2 different days'),
  ('region-1', 'regions', 1, 30, 'Fly through one of the named regions'),
  ('crew-1', 'crew', 1, 40, 'Share a flight with a crew member'),
  ('distance-50', 'distance_nm', 50, 30, 'Fly 50 NM in total');

create table public.pilot_challenges (
  pilot uuid not null references public.profiles (id) on delete cascade,
  week date not null,
  slot smallint not null check (slot between 1 and 3),
  template text not null references public.challenge_templates (id),
  rerolls integer not null default 0,
  claimed_at timestamptz,
  primary key (pilot, week, slot)
);
alter table public.pilot_challenges enable row level security;
create policy "own challenges" on public.pilot_challenges for select using (pilot = auth.uid());
grant select on public.pilot_challenges to authenticated;

create table public.challenge_rerolls (
  pilot uuid not null references public.profiles (id) on delete cascade,
  week date not null,
  used integer not null default 0,
  primary key (pilot, week)
);
alter table public.challenge_rerolls enable row level security;

create function public.zulu_week(p_now timestamptz default now()) returns date
language sql stable set search_path = '' as $$ select date_trunc('week', p_now at time zone 'UTC')::date; $$;

-- Progress on one metric for a pilot in a week. Testers (`npm run try`) set
-- challenges_any_week so older sample flights count.
create function public.challenge_progress(p_pilot uuid, p_metric text, p_week date) returns numeric
language plpgsql stable security definer set search_path = '' as $$
declare
  v_any boolean := coalesce((select (value #>> '{}')::boolean from public.game_settings where key = 'challenges_any_week'), false);
  v_from timestamptz := case when v_any then '-infinity'::timestamptz else p_week::timestamp at time zone 'UTC' end;
  v_to timestamptz := case when v_any then 'infinity'::timestamptz else (p_week + 7)::timestamp at time zone 'UTC' end;
  v numeric;
begin
  with mine as (
    select f.* from public.flights f
    join public.flight_pilots fp on fp.flight_id = f.id and fp.pilot = p_pilot
    where f.status = 'scored' and f.started_at >= v_from and f.started_at < v_to
  )
  select case p_metric
    when 'new_hexes' then (select count(*) from public.personal_cells where owner = p_pilot and first_time >= v_from and first_time < v_to)
    when 'new_airports' then (select count(*) from public.personal_airports where owner = p_pilot and first_time >= v_from and first_time < v_to)
    when 'airports' then (select count(distinct v.airport_ident) from public.flight_visits v join mine on mine.id = v.flight_id)
    when 'flights' then (select count(*) from mine)
    when 'days' then (select count(distinct (started_at at time zone 'UTC')::date) from mine)
    when 'regions' then (select count(distinct rc.region_id) from public.flight_cells fc join mine on mine.id = fc.flight_id join public.region_cells rc on rc.cell = fc.cell)
    when 'crew' then (select count(*) from mine where exists (select 1 from public.flight_crew c where c.flight_id = mine.id))
    when 'distance_nm' then (select coalesce(floor(sum(airborne_km) / 1.852), 0) from mine)
  end into v;
  return coalesce(v, 0);
end $$;
revoke execute on function public.challenge_progress(uuid, text, date) from public, anon, authenticated;

-- A template for a slot that isn't already in the pilot's week.
create function public.pick_challenge(p_pilot uuid, p_week date, p_slot int, p_salt int) returns text
language sql stable set search_path = '' as $$
  select t.id from public.challenge_templates t
  where t.id not in (select template from public.pilot_challenges where pilot = p_pilot and week = p_week)
  order by md5(p_pilot::text || p_week::text || p_slot::text || p_salt::text || t.id)
  limit 1;
$$;
revoke execute on function public.pick_challenge(uuid, date, int, int) from public, anon, authenticated;

create function public.my_challenges()
returns table (slot smallint, template text, title text, metric text, target integer, coins integer, progress numeric,
               claimed boolean, week date, rerolls_used integer, reroll_cost integer, balance integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_week date := public.zulu_week();
  s int;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  for s in 1..3 loop
    insert into public.pilot_challenges (pilot, week, slot, template)
    select auth.uid(), v_week, s, public.pick_challenge(auth.uid(), v_week, s, 0)
    on conflict do nothing;
  end loop;
  return query
    with r as (select coalesce((select used from public.challenge_rerolls where pilot = auth.uid() and week = v_week), 0) as used)
    select c.slot, c.template, t.title, t.metric, t.target, t.coins,
           least(public.challenge_progress(auth.uid(), t.metric, v_week), t.target::numeric),
           c.claimed_at is not null, v_week, r.used, case when r.used = 0 then 0 else 40 end, public.coin_balance(auth.uid())
    from public.pilot_challenges c join public.challenge_templates t on t.id = c.template, r
    where c.pilot = auth.uid() and c.week = v_week
    order by c.slot;
end $$;

create function public.claim_challenge(p_slot int) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_week date := public.zulu_week();
  c record;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform public.lock_wallet(auth.uid());
  select pc.*, t.metric, t.target, t.coins into c from public.pilot_challenges pc join public.challenge_templates t on t.id = pc.template
  where pc.pilot = auth.uid() and pc.week = v_week and pc.slot = p_slot;
  if c is null then raise exception 'No such challenge this week.'; end if;
  if c.claimed_at is not null then raise exception 'Already collected.'; end if;
  if public.challenge_progress(auth.uid(), c.metric, v_week) < c.target then raise exception 'Not done yet.'; end if;
  update public.pilot_challenges set claimed_at = now() where pilot = auth.uid() and week = v_week and slot = p_slot;
  insert into public.coin_ledger (pilot, amount, reason, ref) values (auth.uid(), c.coins, 'challenge', v_week::text || ':' || p_slot);
  return public.coin_balance(auth.uid());
end $$;

-- Swap one challenge for another: the first swap each week is free, then 40 coins.
create function public.reroll_challenge(p_slot int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_week date := public.zulu_week();
  v_used int;
  v_cost int;
  c public.pilot_challenges;
  v_new text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform public.lock_wallet(auth.uid());
  select * into c from public.pilot_challenges where pilot = auth.uid() and week = v_week and slot = p_slot;
  if c is null then raise exception 'No such challenge this week.'; end if;
  if c.claimed_at is not null then raise exception 'That one is already collected.'; end if;
  v_used := coalesce((select used from public.challenge_rerolls where pilot = auth.uid() and week = v_week), 0);
  v_cost := case when v_used = 0 then 0 else 40 end;
  if v_cost > public.coin_balance(auth.uid()) then raise exception 'Not enough coins for another swap (% needed).', v_cost; end if;
  v_new := public.pick_challenge(auth.uid(), v_week, p_slot, c.rerolls + 1);
  if v_new is null then raise exception 'No other challenges left this week.'; end if;
  update public.pilot_challenges set template = v_new, rerolls = rerolls + 1 where pilot = auth.uid() and week = v_week and slot = p_slot;
  insert into public.challenge_rerolls (pilot, week, used) values (auth.uid(), v_week, 1)
    on conflict (pilot, week) do update set used = public.challenge_rerolls.used + 1;
  if v_cost > 0 then
    insert into public.coin_ledger (pilot, amount, reason, ref) values (auth.uid(), -v_cost, 'reroll', v_week::text || ':' || (v_used + 1));
  end if;
end $$;

-- ── Daily shop ──────────────────────────────────────────────────────────
-- A fixed catalogue (mirrors packages/core/src/shop.ts); each Zulu day shows
-- 2 aircraft, 1 shape, 1 finish and 2 colours, the same for everyone.
create table public.shop_items (
  id text primary key,
  kind text not null check (kind in ('glyph', 'shape', 'finish', 'color')),
  value text not null,
  label text not null,
  price integer not null check (price > 0),
  unique (kind, value)
);
alter table public.shop_items enable row level security;
create policy "catalogue is public" on public.shop_items for select using (true);
grant select on public.shop_items to authenticated;

insert into public.shop_items (id, kind, value, label, price) values
  ('glyph-jet', 'glyph', 'jet', 'Fighter jet', 300),
  ('glyph-airliner', 'glyph', 'airliner', 'Airliner', 300),
  ('glyph-biplane', 'glyph', 'biplane', 'Biplane', 250),
  ('glyph-floatplane', 'glyph', 'floatplane', 'Floatplane', 250),
  ('glyph-helicopter', 'glyph', 'helicopter', 'Helicopter', 250),
  ('glyph-glider', 'glyph', 'glider', 'Glider', 200),
  ('glyph-bushplane', 'glyph', 'bushplane', 'Bush plane', 200),
  ('glyph-balloon', 'glyph', 'balloon', 'Hot-air balloon', 200),
  ('shape-roundel', 'shape', 'roundel', 'Roundel', 180),
  ('shape-wings', 'shape', 'wings', 'Wings badge', 220),
  ('shape-octagon', 'shape', 'octagon', 'Octagon', 150),
  ('finish-glossy', 'finish', 'glossy', 'Glossy 3D', 150),
  ('finish-chrome', 'finish', 'chrome', 'Chrome 3D', 250),
  ('finish-gold', 'finish', 'gold', 'Gold 3D', 350),
  ('finish-glass', 'finish', 'glass', 'Glass 3D', 250),
  ('color-00b4d8', 'color', '#00B4D8', 'Sky cyan', 80),
  ('color-c9a227', 'color', '#C9A227', 'Brass', 80),
  ('color-9aa5b1', 'color', '#9AA5B1', 'Aluminium', 80),
  ('color-d6336c', 'color', '#D6336C', 'Raspberry', 80),
  ('color-0f172a', 'color', '#0F172A', 'Midnight', 80),
  ('color-2f9e44', 'color', '#2F9E44', 'Runway green', 80);

create table public.pilot_items (
  pilot uuid not null references public.profiles (id) on delete cascade,
  item text not null references public.shop_items (id),
  bought_at timestamptz not null default now(),
  primary key (pilot, item)
);
alter table public.pilot_items enable row level security;
create policy "own items" on public.pilot_items for select using (pilot = auth.uid());
grant select on public.pilot_items to authenticated;

create function public.shop_rotation(p_day date) returns setof text
language sql stable set search_path = '' as $$
  select id from (
    select i.id, i.kind, row_number() over (partition by i.kind order by md5(p_day::text || i.id)) as n
    from public.shop_items i
  ) x
  where n <= case kind when 'glyph' then 2 when 'color' then 2 else 1 end;
$$;

create function public.shop_today()
returns table (id text, kind text, value text, label text, price integer, owned boolean, day date, balance integer)
language sql stable security definer set search_path = '' as $$
  select i.id, i.kind, i.value, i.label, i.price,
         exists (select 1 from public.pilot_items p where p.pilot = auth.uid() and p.item = i.id),
         (now() at time zone 'UTC')::date, public.coin_balance(auth.uid())
  from public.shop_items i
  where i.id in (select public.shop_rotation((now() at time zone 'UTC')::date))
  order by case i.kind when 'glyph' then 1 when 'finish' then 2 when 'shape' then 3 else 4 end, i.price desc, i.id;
$$;

create function public.buy_item(p_item text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_price int;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform public.lock_wallet(auth.uid());
  if p_item not in (select public.shop_rotation((now() at time zone 'UTC')::date)) then raise exception 'That isn''t in today''s shop.'; end if;
  if exists (select 1 from public.pilot_items where pilot = auth.uid() and item = p_item) then raise exception 'You already have it.'; end if;
  select price into v_price from public.shop_items where id = p_item;
  if v_price > public.coin_balance(auth.uid()) then raise exception 'Not enough coins yet.'; end if;
  insert into public.pilot_items (pilot, item) values (auth.uid(), p_item);
  insert into public.coin_ledger (pilot, amount, reason, ref) values (auth.uid(), -v_price, 'shop', p_item);
  return public.coin_balance(auth.uid());
end $$;

-- Emblems may now use shop extras and a 3D finish, but only ones the pilot owns.
create or replace function public.valid_emblem(e jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select e is null or (
    jsonb_typeof(e) = 'object'
    and (select count(*) from jsonb_object_keys(e) k where k not in ('shape', 'color', 'glyph', 'finish')) = 0
    and e->>'shape' in ('hex', 'circle', 'shield', 'diamond', 'roundel', 'wings', 'octagon')
    and e->>'color' in ('#1C5CFF', '#E8452C', '#00A884', '#FFB400', '#8A3FFC', '#FF3D7F', '#0B7285', '#2B2D42', '#F76707', '#5C940D',
                        '#00B4D8', '#C9A227', '#9AA5B1', '#D6336C', '#0F172A', '#2F9E44')
    and e->>'glyph' in ('plane', 'star', 'mountain', 'bolt', 'compass', 'wave', 'sun', 'feather', 'initials',
                        'jet', 'airliner', 'biplane', 'floatplane', 'helicopter', 'glider', 'bushplane', 'balloon')
    and coalesce(e->>'finish', 'flat') in ('flat', 'glossy', 'chrome', 'gold', 'glass'));
$$;

create function public.check_emblem_owned() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if new.emblem is null or new.emblem is not distinct from old.emblem then return new; end if;
  foreach k in array array['glyph', 'shape', 'finish', 'color'] loop
    if exists (select 1 from public.shop_items i where i.kind = k and i.value = new.emblem ->> k)
       and not exists (select 1 from public.pilot_items p join public.shop_items i on i.id = p.item
                       where p.pilot = new.id and i.kind = k and i.value = new.emblem ->> k) then
      raise exception 'Get that % in the shop first.', case k when 'glyph' then 'symbol' else k end;
    end if;
  end loop;
  return new;
end $$;
create trigger emblem_owned before update of emblem on public.profiles
  for each row execute function public.check_emblem_owned();

do $$
declare f text;
begin
  foreach f in array array['my_coins()', 'gift_box(date)', 'claim_gift()', 'my_challenges()', 'claim_challenge(int)',
                           'reroll_challenge(int)', 'shop_today()', 'buy_item(text)', 'zulu_week(timestamptz)', 'shop_rotation(date)', 'gift_tier_coins(int)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
