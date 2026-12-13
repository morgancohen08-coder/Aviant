-- Emblems (the badge each pilot designs: shape, colour, symbol) and the
-- pilot's own progress numbers for milestones. Both are cosmetic: nothing
-- here changes scoring or standings.

-- Allowed values mirror packages/core/src/emblem.ts (a test checks they agree).
create function public.valid_emblem(e jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select e is null or (
    jsonb_typeof(e) = 'object'
    and (select count(*) from jsonb_object_keys(e)) = 3
    and e->>'shape' in ('hex', 'circle', 'shield', 'diamond')
    and e->>'color' in ('#1C5CFF', '#E8452C', '#00A884', '#FFB400', '#8A3FFC', '#FF3D7F', '#0B7285', '#2B2D42', '#F76707', '#5C940D')
    and e->>'glyph' in ('plane', 'star', 'mountain', 'bolt', 'compass', 'wave', 'sun', 'feather', 'initials'));
$$;
alter table public.profiles add column emblem jsonb constraint emblem_valid check (public.valid_emblem(emblem));
grant update (emblem) on public.profiles to authenticated;

-- Boards now also return each pilot's emblem (null = the app draws their default).
drop function public.leaderboard_held(text, text);
create function public.leaderboard_held(p_airport text, p_season text)
returns table (rank bigint, display_name text, hex_days numeric, hexes_now bigint, is_me boolean, emblem jsonb, seed text)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by x.hex_days desc), p.display_name, x.hex_days,
         (select count(*) from public.season_holders h where h.season = p_season and h.holder = p.id),
         p.id = auth.uid(), p.emblem, md5(p.id::text)
  from public.hex_days_held(p_season, (p_season || '-01')::date::timestamp at time zone 'UTC',
                            ((p_season || '-01')::date + interval '1 month')::timestamp at time zone 'UTC') x
  join public.profiles p on p.id = x.owner
  where p.home_airport = p_airport and p.competitive_opt_in
  order by 3 desc, 2;
$$;

drop function public.leaderboard_new(text, text, text);
create function public.leaderboard_new(p_airport text, p_season text, p_tz text default 'UTC')
returns table (rank bigint, display_name text, new_hexes bigint, is_me boolean, emblem jsonb, seed text)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by count(pc.cell) desc), p.display_name, count(pc.cell), p.id = auth.uid(), p.emblem, md5(p.id::text)
  from public.profiles p
  join public.personal_cells pc on pc.owner = p.id
    and to_char(pc.first_time at time zone p_tz, 'YYYY-MM') = p_season
    and public.flight_not_failed(pc.first_flight_id)
  where p.home_airport = p_airport and p.competitive_opt_in
  group by p.id, p.display_name, p.emblem
  order by 3 desc, 2;
$$;

drop function public.leaderboard_distance(text, text);
create function public.leaderboard_distance(p_airport text, p_season text)
returns table (rank bigint, display_name text, distance_points numeric, is_me boolean, emblem jsonb, seed text)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by sum(d.points) desc), p.display_name, round(sum(d.points), 1), p.id = auth.uid(), p.emblem, md5(p.id::text)
  from public.profiles p
  join public.daily_distance d on d.owner = p.id and d.season = p_season
  where p.home_airport = p_airport and p.competitive_opt_in
  group by p.id, p.display_name, p.emblem
  order by 3 desc, 2;
$$;

drop function public.leaderboard_airports(text, text);
create function public.leaderboard_airports(p_airport text, p_season text)
returns table (rank bigint, display_name text, new_airports bigint, is_me boolean, emblem jsonb, seed text)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by count(pa.airport_ident) desc), p.display_name, count(pa.airport_ident), p.id = auth.uid(), p.emblem, md5(p.id::text)
  from public.profiles p
  join public.personal_airports pa on pa.owner = p.id
    and to_char(pa.first_time at time zone 'UTC', 'YYYY-MM') = p_season
    and public.flight_not_failed(pa.first_flight_id)
  where p.home_airport = p_airport and p.competitive_opt_in
  group by p.id, p.display_name, p.emblem
  order by 3 desc, 2;
$$;

drop function public.leaderboard_crowns(text, text);
create function public.leaderboard_crowns(p_airport text, p_season text)
returns table (rank bigint, display_name text, bonus numeric, crowns bigint, is_me boolean, emblem jsonb, seed text)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by b.bonus desc), p.display_name, b.bonus, b.crowns, p.id = auth.uid(), p.emblem, md5(p.id::text)
  from public.season_crown_bonus(p_season) b
  join public.profiles p on p.id = b.owner
  where p.home_airport = p_airport and p.competitive_opt_in
  order by 3 desc, 2;
$$;

drop function public.region_standings(text, text, text, date);
create function public.region_standings(p_kind text, p_id text, p_period text, p_date date)
returns table (place bigint, display_name text, title_style text, score numeric, is_me boolean, emblem jsonb, seed text)
language sql stable security definer set search_path = '' as $$
  select r.place, p.display_name, p.title_style, r.score, p.id = auth.uid(), p.emblem, md5(p.id::text)
  from public.period_bounds(p_period, p_date) b,
       lateral (select * from public.area_ranking(p_id, b.p_from, b.p_to) where p_kind = 'area'
                union all
                select * from public.airport_ranking(p_id, b.p_from, b.p_to) where p_kind = 'airport') r
  join public.profiles p on p.id = r.owner
  order by r.place;
$$;

-- The pilot's own totals, for milestones and the progress card. Only counts,
-- only for the signed-in pilot. Months flown is a running total that never
-- resets or "breaks": nothing here rewards flying on a schedule (principle 1).
create function public.my_progress() returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select f.* from public.flights f
    join public.flight_pilots fp on fp.flight_id = f.id and fp.pilot = auth.uid()
    where f.status in ('scored', 'flagged')
  )
  select jsonb_build_object(
    'flights', (select count(*) from mine),
    'hexes', (select count(*) from public.personal_cells where owner = auth.uid()),
    'airports', (select count(*) from public.personal_airports where owner = auth.uid()),
    'months_flown', (select count(distinct to_char(started_at at time zone 'UTC', 'YYYY-MM')) from mine),
    'km', coalesce((select round(sum(airborne_km)::numeric) from mine), 0),
    'takeovers', (select count(*) from public.flight_takeovers t join mine on mine.id = t.flight_id),
    'regions', (select count(distinct rc.region_id) from public.region_cells rc
                join public.personal_cells pc on pc.cell = rc.cell and pc.owner = auth.uid()),
    'crew_flights', (select count(*) from public.flight_crew where member = auth.uid()),
    'in_club', exists (select 1 from public.team_members where member = auth.uid() and left_at is null)
  );
$$;

do $$
declare f text;
begin
  foreach f in array array['leaderboard_held(text, text)', 'leaderboard_new(text, text, text)', 'leaderboard_distance(text, text)',
                           'leaderboard_airports(text, text)', 'leaderboard_crowns(text, text)', 'region_standings(text, text, text, date)', 'my_progress()']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Every pilot starts with a random emblem (they can redesign it any time).
create function public.random_emblem() returns jsonb
language sql volatile set search_path = '' as $$
  select jsonb_build_object(
    'shape', (array['hex', 'circle', 'shield', 'diamond'])[1 + floor(random() * 4)::int],
    'color', (array['#1C5CFF', '#E8452C', '#00A884', '#FFB400', '#8A3FFC', '#FF3D7F', '#0B7285', '#2B2D42', '#F76707', '#5C940D'])[1 + floor(random() * 10)::int],
    'glyph', (array['plane', 'star', 'mountain', 'bolt', 'compass', 'wave', 'sun', 'feather'])[1 + floor(random() * 8)::int]);
$$;
alter table public.profiles alter column emblem set default public.random_emblem();
update public.profiles set emblem = public.random_emblem() where emblem is null;
