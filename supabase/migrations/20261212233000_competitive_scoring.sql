-- Milestone 3: aircraft classes, monthly competitive scoring, takeovers, leaderboards.
-- The point rules (class weights, daily taper, time zone) live in TypeScript
-- config; the worker computes daily_points and Postgres derives holders.

alter table public.aircraft
  add column class text not null default 'trainer' check (class in ('trainer', 'high_performance', 'turboprop'));

alter table public.flights
  add column claimed_class text not null default 'trainer' check (claimed_class in ('trainer', 'high_performance', 'turboprop')),
  add column aircraft_class text check (aircraft_class in ('trainer', 'high_performance', 'turboprop')),
  add column class_bumped boolean not null default false,
  add column cruise_kt real,
  -- Cumulative airborne km at each airborne minute, for the distance board.
  add column distance_profile real[];

-- Seconds of airborne time within the flight before the hex was first crossed (for the daily taper).
alter table public.flight_cells add column airborne_offset_sec integer not null default 0;

-- One row per pilot, hex and day: the "one point per hex per day" rule is this primary key.
create table public.daily_points (
  season text not null,              -- 'YYYY-MM' in the scoring time zone
  owner uuid not null references public.profiles (id) on delete cascade,
  cell bigint not null,
  day date not null,
  points numeric(6, 3) not null check (points > 0),
  flight_id uuid not null references public.flights (id) on delete cascade,
  earned_at timestamptz not null,
  primary key (season, owner, cell, day)
);
create index daily_points_cell on public.daily_points (season, cell);

-- Class- and taper-weighted airborne distance per pilot per day (board 3).
create table public.daily_distance (
  season text not null,
  owner uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  points numeric(9, 3) not null check (points > 0),
  primary key (season, owner, day)
);

-- Hexes this flight took from someone else, for the post-flight screen.
create table public.flight_takeovers (
  flight_id uuid not null references public.flights (id) on delete cascade,
  cell bigint not null,
  previous_holder uuid references public.profiles (id) on delete set null,
  primary key (flight_id, cell)
);

alter table public.jobs drop constraint jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check
  check (kind in ('process_flight', 'verify_adsb', 'delete_file', 'delete_account', 'rescore_days'));

-- submit_flight now takes the class the pilot says they flew.
drop function public.submit_flight(text, text);
create function public.submit_flight(p_file_path text, p_registration text default null, p_class text default 'trainer')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if split_part(p_file_path, '/', 1) <> auth.uid()::text then
    raise exception 'file must be in your own folder';
  end if;
  insert into public.flights (owner, file_path, registration, claimed_class)
    values (auth.uid(), p_file_path, nullif(upper(trim(p_registration)), ''), coalesce(p_class, 'trainer'))
    returning id into v_id;
  insert into public.jobs (kind, payload) values ('process_flight', jsonb_build_object('flight_id', v_id));
  return v_id;
end $$;
revoke execute on function public.submit_flight(text, text, text) from public, anon;
grant execute on function public.submit_flight(text, text, text) to authenticated;

-- Deleting a flight now also re-scores the pilot's affected days.
create or replace function public.after_flight_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles where id = old.owner) then
    perform public.rebuild_personal_cells(old.owner);
    if old.started_at is not null then
      insert into public.jobs (kind, payload) values ('rescore_days', jsonb_build_object(
        'owner', old.owner, 'from', old.started_at, 'to', old.ended_at));
    end if;
  end if;
  insert into public.jobs (kind, payload) values ('delete_file', jsonb_build_object('path', old.file_path));
  return old;
end $$;

-- Current holder of each hex in a season, among pilots who opted in to the
-- competitive map. Most points wins; equal points go to whoever reached that
-- total first (the earlier time of their latest point).
create view public.season_holders with (security_invoker = false) as
select distinct on (t.season, t.cell) t.season, t.cell, t.owner as holder, t.total, t.reached_at
from (
  select dp.season, dp.cell, dp.owner, sum(dp.points) as total, max(dp.earned_at) as reached_at
  from public.daily_points dp
  join public.profiles p on p.id = dp.owner and p.competitive_opt_in
  group by dp.season, dp.cell, dp.owner
) t
order by t.season, t.cell, t.total desc, t.reached_at asc, t.owner;
revoke all on public.season_holders from anon, authenticated;

-- Competitive map for a season: hexes and their holder's display name only.
create function public.competitive_map(p_season text)
returns table (cell bigint, holder_name text, is_me boolean, total numeric)
language sql stable security definer set search_path = '' as $$
  select h.cell, p.display_name, h.holder = auth.uid(), h.total
  from public.season_holders h join public.profiles p on p.id = h.holder
  where h.season = p_season;
$$;

-- Board 1: hexes held this season, for pilots based at an airport.
create function public.leaderboard_held(p_airport text, p_season text)
returns table (rank bigint, display_name text, hexes bigint, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by count(h.cell) desc), p.display_name, count(h.cell), p.id = auth.uid()
  from public.profiles p
  join public.season_holders h on h.holder = p.id and h.season = p_season
  where p.home_airport = p_airport and p.competitive_opt_in
  group by p.id, p.display_name
  order by 3 desc, 2;
$$;

-- Board 2: new personal hexes first flown this season (doesn't depend on anyone else).
create function public.leaderboard_new(p_airport text, p_season text, p_tz text default 'America/Edmonton')
returns table (rank bigint, display_name text, new_hexes bigint, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by count(pc.cell) desc), p.display_name, count(pc.cell), p.id = auth.uid()
  from public.profiles p
  join public.personal_cells pc on pc.owner = p.id
    and to_char(pc.first_time at time zone p_tz, 'YYYY-MM') = p_season
  where p.home_airport = p_airport and p.competitive_opt_in
  group by p.id, p.display_name
  order by 3 desc, 2;
$$;

-- Board 3: distance flown this season, weighted by class and the daily taper.
create function public.leaderboard_distance(p_airport text, p_season text)
returns table (rank bigint, display_name text, distance_points numeric, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by sum(d.points) desc), p.display_name, round(sum(d.points), 1), p.id = auth.uid()
  from public.profiles p
  join public.daily_distance d on d.owner = p.id and d.season = p_season
  where p.home_airport = p_airport and p.competitive_opt_in
  group by p.id, p.display_name
  order by 3 desc, 2;
$$;

revoke execute on function public.competitive_map(text) from public, anon;
revoke execute on function public.leaderboard_distance(text, text) from public, anon;
grant execute on function public.leaderboard_distance(text, text) to authenticated;
revoke execute on function public.leaderboard_held(text, text) from public, anon;
revoke execute on function public.leaderboard_new(text, text, text) from public, anon;
grant execute on function public.competitive_map(text) to authenticated;
grant execute on function public.leaderboard_held(text, text) to authenticated;
grant execute on function public.leaderboard_new(text, text, text) to authenticated;

alter table public.daily_points enable row level security;
alter table public.flight_takeovers enable row level security;
alter table public.daily_distance enable row level security;
create policy "own daily distance" on public.daily_distance for select using (owner = auth.uid());
create policy "own daily points" on public.daily_points for select using (owner = auth.uid());
create policy "own takeovers" on public.flight_takeovers for select
  using (exists (select 1 from public.flights f where f.id = flight_id and f.owner = auth.uid()));

-- Takeovers for one of my flights, with the previous holder's display name.
create function public.my_flight_takeovers(p_flight uuid)
returns table (cell bigint, previous_holder_name text)
language sql stable security definer set search_path = '' as $$
  select t.cell, p.display_name
  from public.flight_takeovers t
  join public.flights f on f.id = t.flight_id and f.owner = auth.uid()
  left join public.profiles p on p.id = t.previous_holder
  where t.flight_id = p_flight;
$$;
revoke execute on function public.my_flight_takeovers(uuid) from public, anon;
grant execute on function public.my_flight_takeovers(uuid) to authenticated;
