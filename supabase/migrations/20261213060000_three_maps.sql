-- Three maps (Morgan, Dec 2026):
--   personal: every hex ever flown (unchanged, personal_cells);
--   ranked:   resets monthly; the last pilot to fly a hex owns it (no points);
--   club:     armor per club, rivals wear it down, flips straight to 1 (cap in config).
-- The worker replays each month from daily_points (which keep the taper, the
-- ADS-B exclusion and crew) in the order hexes were flown, and stores:
--   ranked_changes: every change of hands, so the holder at any time is known;
--   club_cells:     each hex's club and armor now.

-- When the track was last in the hex (ranked goes by the latest touch).
alter table public.flight_cells
  add column last_time timestamptz,
  add column last_offset_sec integer;

create table public.ranked_changes (
  season text not null,
  cell bigint not null,
  holder uuid not null references public.profiles (id) on delete cascade,
  at timestamptz not null,
  primary key (season, cell, at, holder)
);
create index ranked_changes_latest on public.ranked_changes (season, cell, at desc);

-- Holders now: the latest change per hex. Same columns as before, so the map
-- and boards keep working (total is no longer used).
drop view public.season_holders;
create view public.season_holders with (security_invoker = false) as
select distinct on (rc.season, rc.cell) rc.season, rc.cell, rc.holder, 0::numeric as total, rc.at as reached_at
from public.ranked_changes rc
order by rc.season, rc.cell, rc.at desc, rc.holder;
revoke all on public.season_holders from anon, authenticated;

-- Area crowns: most hexes held in the region when the week or month ends.
create or replace function public.area_ranking(p_region text, p_from timestamptz, p_to timestamptz)
returns table (owner uuid, score numeric, reached timestamptz, place bigint)
language sql stable security definer set search_path = '' as $$
  with held as (
    select distinct on (rc.cell) rc.cell, rc.holder, rc.at
    from public.ranked_changes rc
    join public.region_cells reg on reg.cell = rc.cell and reg.region_id = p_region
    where rc.season = to_char((p_to - interval '1 second') at time zone 'UTC', 'YYYY-MM') and rc.at < p_to
    order by rc.cell, rc.at desc, rc.holder
  )
  select t.owner, t.score, t.reached, row_number() over (order by t.score desc, t.reached asc, t.owner)
  from (
    select h.holder as owner, count(*)::numeric as score, max(h.at) as reached
    from held h
    join public.profiles p on p.id = h.holder and p.competitive_opt_in
    group by h.holder
  ) t;
$$;

-- ---------------------------------------------------------------- clubs
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint team_name_length check (char_length(name) between 2 and 40)
);
create unique index teams_name_unique on public.teams (lower(name));

create table public.team_members (
  id bigint generated always as identity primary key,
  team_id uuid not null references public.teams (id) on delete cascade,
  member uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  -- Counts from the next Monday 00:00Z (no hopping to the winning club mid-week).
  effective_from timestamptz not null,
  left_at timestamptz
);
create unique index team_members_one_active on public.team_members (member) where left_at is null;
create index team_members_team on public.team_members (team_id) where left_at is null;

create table public.club_cells (
  season text not null,
  cell bigint not null,
  team_id uuid not null references public.teams (id) on delete cascade,
  armor smallint not null check (armor >= 1),
  at timestamptz not null,
  primary key (season, cell)
);

alter table public.jobs drop constraint jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check
  check (kind in ('process_flight', 'verify_adsb', 'delete_file', 'delete_account', 'rescore_days', 'crew_changed', 'recompute_season'));

-- Joining or leaving the boards changes who holds what: replay the months concerned.
create function public.after_opt_in_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.competitive_opt_in is distinct from old.competitive_opt_in then
    -- Every month the pilot has points in (the worker skips closed months).
    insert into public.jobs (kind, payload)
    select 'recompute_season', jsonb_build_object('season', s.season)
    from (select distinct season from public.daily_points where owner = new.id) s;
  end if;
  return new;
end $$;
create trigger profiles_opt_in_change after update of competitive_opt_in on public.profiles
  for each row execute function public.after_opt_in_change();

create function public.next_monday_utc() returns timestamptz
language sql stable set search_path = '' as $$
  select (date_trunc('week', now() at time zone 'UTC') + interval '7 days') at time zone 'UTC';
$$;

create function public.create_team(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_team uuid;
  v_code text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.team_members where member = auth.uid() and left_at is null) then
    raise exception 'You''re already in a club. Leave it first to start a new one.';
  end if;
  if exists (select 1 from public.teams where lower(name) = lower(trim(p_name))) then
    raise exception 'There''s already a club with that name.';
  end if;
  loop
    v_code := public.new_crew_code();
    exit when not exists (select 1 from public.teams where code = v_code);
  end loop;
  insert into public.teams (name, code, created_by) values (trim(p_name), v_code, auth.uid()) returning id into v_team;
  insert into public.team_members (team_id, member, effective_from) values (v_team, auth.uid(), public.next_monday_utc());
  return v_code;
end $$;

create function public.join_team(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_team public.teams;
  v_max int := coalesce((select (value #>> '{}')::int from public.game_settings where key = 'club_max_members'), 30);
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into v_team from public.teams where code = upper(regexp_replace(p_code, '\s', '', 'g'));
  if v_team.id is null then raise exception 'That club code isn''t valid. Check it with the club.'; end if;
  if exists (select 1 from public.team_members where member = auth.uid() and left_at is null) then
    raise exception 'You''re already in a club. Leave it first to join another.';
  end if;
  if (select count(*) from public.team_members where team_id = v_team.id and left_at is null) >= v_max then
    raise exception 'That club is full (% pilots).', v_max;
  end if;
  insert into public.team_members (team_id, member, effective_from) values (v_team.id, auth.uid(), public.next_monday_utc());
  return v_team.name;
end $$;

create function public.leave_team() returns void
language sql security definer set search_path = '' as $$
  update public.team_members set left_at = now() where member = auth.uid() and left_at is null;
$$;

-- My club: name, code (members share it) and members' display names.
create function public.my_team()
returns table (team_name text, code text, member_name text, is_me boolean, counts_from timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.name, t.code, p.display_name, m.member = auth.uid(), m.effective_from
  from public.team_members me
  join public.teams t on t.id = me.team_id
  join public.team_members m on m.team_id = t.id and m.left_at is null
  join public.profiles p on p.id = m.member
  where me.member = auth.uid() and me.left_at is null
  order by p.display_name;
$$;

-- The club map for a month: hexes, club name and armor (no pilots, no routes).
create function public.club_map(p_season text)
returns table (cell bigint, team_name text, armor smallint, is_mine boolean)
language sql stable security definer set search_path = '' as $$
  select c.cell, t.name, c.armor,
         c.team_id = (select team_id from public.team_members where member = auth.uid() and left_at is null)
  from public.club_cells c join public.teams t on t.id = c.team_id
  where c.season = p_season;
$$;

-- Club board: hexes held this month.
create function public.leaderboard_clubs(p_season text)
returns table (rank bigint, team_name text, hexes bigint, armor bigint, members bigint, is_mine boolean)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by count(c.cell) desc), t.name, count(c.cell), sum(c.armor)::bigint,
         (select count(*) from public.team_members m where m.team_id = t.id and m.left_at is null),
         t.id = (select team_id from public.team_members where member = auth.uid() and left_at is null)
  from public.club_cells c join public.teams t on t.id = c.team_id
  where c.season = p_season
  group by t.id, t.name
  order by 3 desc, 2;
$$;

revoke execute on function public.next_monday_utc() from public, anon, authenticated;
revoke execute on function public.create_team(text) from public, anon;
revoke execute on function public.join_team(text) from public, anon;
revoke execute on function public.leave_team() from public, anon;
revoke execute on function public.my_team() from public, anon;
revoke execute on function public.club_map(text) from public, anon;
revoke execute on function public.leaderboard_clubs(text) from public, anon;
grant execute on function public.create_team(text) to authenticated;
grant execute on function public.join_team(text) to authenticated;
grant execute on function public.leave_team() to authenticated;
grant execute on function public.my_team() to authenticated;
grant execute on function public.club_map(text) to authenticated;
grant execute on function public.leaderboard_clubs(text) to authenticated;

alter table public.ranked_changes enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.club_cells enable row level security;
-- No direct table access: the functions above are the only window.

-- ---------------------------------------------------------------- hold time
-- Morgan: the ranked competition is won by how long you held hexes. Each
-- change of hands starts a holding that ends at the next change, the end of
-- the month (reset) or now. Measured in flight time, not upload time.
create function public.ranked_holdings(p_season text)
returns table (cell bigint, holder uuid, held_from timestamptz, held_to timestamptz)
language sql stable security definer set search_path = '' as $$
  select rc.cell, rc.holder, rc.at,
         least(coalesce(lead(rc.at) over (partition by rc.cell order by rc.at, rc.holder),
                        ((p_season || '-01')::date + interval '1 month')::timestamp at time zone 'UTC'),
               ((p_season || '-01')::date + interval '1 month')::timestamp at time zone 'UTC',
               now())
  from public.ranked_changes rc
  where rc.season = p_season;
$$;
revoke execute on function public.ranked_holdings(text) from public, anon, authenticated;

-- Hex-days held by each opted-in pilot over [p_from, p_to), optionally only in a region.
create function public.hex_days_held(p_season text, p_from timestamptz, p_to timestamptz, p_region text default null)
returns table (owner uuid, hex_days numeric, reached timestamptz)
language sql stable security definer set search_path = '' as $$
  select h.holder,
         round(sum(extract(epoch from (least(h.held_to, p_to) - greatest(h.held_from, p_from))) / 86400.0)::numeric, 2),
         min(h.held_from)
  from public.ranked_holdings(p_season) h
  join public.profiles p on p.id = h.holder and p.competitive_opt_in
  where h.held_to > p_from and h.held_from < p_to
    and (p_region is null or exists (select 1 from public.region_cells rc where rc.region_id = p_region and rc.cell = h.cell))
  group by h.holder;
$$;
revoke execute on function public.hex_days_held(text, timestamptz, timestamptz, text) from public, anon, authenticated;

-- Area crowns: most hex-days held in the region over the week or month.
create or replace function public.area_ranking(p_region text, p_from timestamptz, p_to timestamptz)
returns table (owner uuid, score numeric, reached timestamptz, place bigint)
language sql stable security definer set search_path = '' as $$
  with seasons as (
    select distinct to_char(d at time zone 'UTC', 'YYYY-MM') as s
    from generate_series(p_from, p_to - interval '1 second', interval '1 day') d
  ),
  t as (
    select x.owner, sum(x.hex_days) as score, min(x.reached) as reached
    from seasons, lateral public.hex_days_held(seasons.s, p_from, p_to, p_region) x
    group by x.owner
  )
  select t.owner, t.score, t.reached, row_number() over (order by t.score desc, t.reached asc, t.owner)
  from t where t.score > 0;
$$;

-- Board 1, now: hex-days held this month (and hexes held right now), for pilots based at an airport.
drop function public.leaderboard_held(text, text);
create function public.leaderboard_held(p_airport text, p_season text)
returns table (rank bigint, display_name text, hex_days numeric, hexes_now bigint, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by x.hex_days desc), p.display_name, x.hex_days,
         (select count(*) from public.season_holders h where h.season = p_season and h.holder = p.id),
         p.id = auth.uid()
  from public.hex_days_held(p_season, (p_season || '-01')::date::timestamp at time zone 'UTC',
                            ((p_season || '-01')::date + interval '1 month')::timestamp at time zone 'UTC') x
  join public.profiles p on p.id = x.owner
  where p.home_airport = p_airport and p.competitive_opt_in
  order by 3 desc, 2;
$$;
revoke execute on function public.leaderboard_held(text, text) from public, anon;
grant execute on function public.leaderboard_held(text, text) to authenticated;
