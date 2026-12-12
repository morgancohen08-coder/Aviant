-- Milestone 4: airports (OurAirports, public domain), visits and stamps, the
-- airports-discovered board, and aircraft type from the national registers.

create table public.airports (
  ident text primary key,             -- OurAirports ident (ICAO or local code, e.g. CYBW, CFX8)
  name text not null,
  type text not null,
  country text not null,
  region text not null default '',
  municipality text not null default '',
  elevation_ft integer,
  lat double precision not null,
  lon double precision not null,
  geog extensions.geography (Point, 4326)
    generated always as (extensions.st_setsrid(extensions.st_makepoint(lon, lat), 4326)::extensions.geography) stored,
  updated_at timestamptz not null default now()
);
create index airports_geog on public.airports using gist (geog);

-- Airports a flight was on the ground at (departure, landing, or a full stop between).
create table public.flight_visits (
  flight_id uuid not null references public.flights (id) on delete cascade,
  airport_ident text not null references public.airports (ident),
  kind text not null check (kind in ('departure', 'landing', 'stop')),
  visited_at timestamptz not null,
  primary key (flight_id, airport_ident, kind, visited_at)
);

-- The pilot's airport collection ("stamps"): first visit to each airport.
create table public.personal_airports (
  owner uuid not null references public.profiles (id) on delete cascade,
  airport_ident text not null references public.airports (ident),
  first_flight_id uuid references public.flights (id) on delete set null,
  first_time timestamptz not null,
  primary key (owner, airport_ident)
);

alter table public.flights
  add column new_airport_count integer,
  add column registry_class text check (registry_class in ('trainer', 'high_performance', 'turboprop'));

-- Aircraft type by registration, from the national registers (FAA for now).
-- Only the aircraft's make, model, engine and speed: never owner details.
create table public.registry_aircraft (
  registration text primary key,      -- normalised: N12345, C-GABC
  country text not null check (country in ('US', 'CA')),
  make text not null,
  model text not null,
  engine_type text not null,
  engines integer,
  cruise_ktas integer,
  class text check (class in ('trainer', 'high_performance', 'turboprop')),
  source text not null,
  updated_at timestamptz not null default now()
);

create function public.rebuild_personal_airports(p_owner uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.personal_airports where owner = p_owner;
  insert into public.personal_airports (owner, airport_ident, first_flight_id, first_time)
  select distinct on (v.airport_ident) p_owner, v.airport_ident, v.flight_id, v.visited_at
  from public.flight_visits v
  join public.flights f on f.id = v.flight_id
  where f.owner = p_owner and f.status in ('scored', 'flagged')
  order by v.airport_ident, v.visited_at;
$$;
revoke execute on function public.rebuild_personal_airports(uuid) from public, anon, authenticated;

create or replace function public.after_flight_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles where id = old.owner) then
    perform public.rebuild_personal_cells(old.owner);
    perform public.rebuild_personal_airports(old.owner);
    if old.started_at is not null then
      insert into public.jobs (kind, payload) values ('rescore_days', jsonb_build_object(
        'owner', old.owner, 'from', old.started_at, 'to', old.ended_at));
    end if;
  end if;
  insert into public.jobs (kind, payload) values ('delete_file', jsonb_build_object('path', old.file_path));
  return old;
end $$;

-- True unless the flight's latest ADS-B check failed.
create function public.flight_not_failed(p_flight uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.result from public.adsb_checks c where c.flight_id = p_flight
                   order by c.checked_at desc limit 1), 'none') <> 'fail';
$$;
revoke execute on function public.flight_not_failed(uuid) from public, anon, authenticated;

-- Board 4: airports visited for the first time this season (Zulu months).
create function public.leaderboard_airports(p_airport text, p_season text)
returns table (rank bigint, display_name text, new_airports bigint, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by count(pa.airport_ident) desc), p.display_name, count(pa.airport_ident), p.id = auth.uid()
  from public.profiles p
  join public.personal_airports pa on pa.owner = p.id
    and to_char(pa.first_time at time zone 'UTC', 'YYYY-MM') = p_season
    and public.flight_not_failed(pa.first_flight_id)
  where p.home_airport = p_airport and p.competitive_opt_in
  group by p.id, p.display_name
  order by 3 desc, 2;
$$;
revoke execute on function public.leaderboard_airports(text, text) from public, anon;
grant execute on function public.leaderboard_airports(text, text) to authenticated;

-- The new-hexes board now also ignores flights that failed the ADS-B check.
drop function public.leaderboard_new(text, text, text);
create function public.leaderboard_new(p_airport text, p_season text, p_tz text default 'UTC')
returns table (rank bigint, display_name text, new_hexes bigint, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by count(pc.cell) desc), p.display_name, count(pc.cell), p.id = auth.uid()
  from public.profiles p
  join public.personal_cells pc on pc.owner = p.id
    and to_char(pc.first_time at time zone p_tz, 'YYYY-MM') = p_season
    and public.flight_not_failed(pc.first_flight_id)
  where p.home_airport = p_airport and p.competitive_opt_in
  group by p.id, p.display_name
  order by 3 desc, 2;
$$;
revoke execute on function public.leaderboard_new(text, text, text) from public, anon;
grant execute on function public.leaderboard_new(text, text, text) to authenticated;

alter table public.airports enable row level security;
alter table public.flight_visits enable row level security;
alter table public.personal_airports enable row level security;
alter table public.registry_aircraft enable row level security;
-- Airport data is public; anyone signed in can read it.
create policy "airports are public" on public.airports for select to authenticated using (true);
create policy "own visits" on public.flight_visits for select
  using (exists (select 1 from public.flights f where f.id = flight_id and f.owner = auth.uid()));
create policy "own airports" on public.personal_airports for select using (owner = auth.uid());
-- registry_aircraft: no user policies (server only).
