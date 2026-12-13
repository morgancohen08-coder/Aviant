-- Shared flights (Morgan's option A): the uploader invites one crew member with
-- a short code; once they accept, both pilots get the hexes, the airport stamps
-- and full competitive points. At most two scoring pilots per aircraft flight
-- (config maxCrewPerFlight = 2: the uploader plus one). A pilot can't be in two
-- aircraft at once, so a code is refused if it overlaps one of their flights.

create table public.flight_crew (
  flight_id uuid primary key references public.flights (id) on delete cascade, -- one crew member per flight
  member uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now()
);
create index flight_crew_member on public.flight_crew (member);

create table public.crew_invites (
  code text primary key,
  flight_id uuid not null unique references public.flights (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Everyone who flew a flight: the uploader and any accepted crew member.
create view public.flight_pilots with (security_invoker = false) as
  select id as flight_id, owner as pilot, true as is_uploader from public.flights
  union all
  select flight_id, member, false from public.flight_crew;
revoke all on public.flight_pilots from anon, authenticated;

alter table public.jobs drop constraint jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check
  check (kind in ('process_flight', 'verify_adsb', 'delete_file', 'delete_account', 'rescore_days', 'crew_changed'));

-- The personal map and stamps now include flights a pilot was crew on.
create or replace function public.rebuild_personal_cells(p_owner uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.personal_cells where owner = p_owner;
  insert into public.personal_cells (owner, cell, first_flight_id, first_time)
  select distinct on (fc.cell) p_owner, fc.cell, fc.flight_id, fc.first_time
  from public.flight_cells fc
  join public.flights f on f.id = fc.flight_id and f.status in ('scored', 'flagged')
  join public.flight_pilots fp on fp.flight_id = f.id and fp.pilot = p_owner
  order by fc.cell, fc.first_time;
$$;

create or replace function public.rebuild_personal_airports(p_owner uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.personal_airports where owner = p_owner;
  insert into public.personal_airports (owner, airport_ident, first_flight_id, first_time)
  select distinct on (v.airport_ident) p_owner, v.airport_ident, v.flight_id, v.visited_at
  from public.flight_visits v
  join public.flights f on f.id = v.flight_id and f.status in ('scored', 'flagged')
  join public.flight_pilots fp on fp.flight_id = f.id and fp.pilot = p_owner
  order by v.airport_ident, v.visited_at;
$$;

-- Airport crowns count landings by crew too.
create or replace function public.airport_ranking(p_ident text, p_from timestamptz, p_to timestamptz)
returns table (owner uuid, score numeric, reached timestamptz, place bigint)
language sql stable security definer set search_path = '' as $$
  select t.owner, t.score, t.reached, row_number() over (order by t.score desc, t.reached asc, t.owner)
  from (
    select d.owner, count(*)::numeric as score, max(d.first_landing) as reached
    from (
      select fp.pilot as owner, (v.visited_at at time zone 'UTC')::date as day, min(v.visited_at) as first_landing
      from public.flight_visits v
      join public.flights f on f.id = v.flight_id and f.status = 'scored' and public.flight_not_failed(f.id)
      join public.flight_pilots fp on fp.flight_id = f.id
      join public.profiles p on p.id = fp.pilot and p.competitive_opt_in
      where v.airport_ident = p_ident and v.kind in ('landing', 'stop')
        and v.visited_at >= p_from and v.visited_at < p_to
      group by fp.pilot, day
    ) d
    group by d.owner
  ) t;
$$;


-- Add a flight's hexes and airports to a pilot's map, keeping anything already there.
create function public.add_crew_flight_to_map(p_flight uuid, p_pilot uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.personal_cells (owner, cell, first_flight_id, first_time)
  select p_pilot, fc.cell, fc.flight_id, fc.first_time from public.flight_cells fc where fc.flight_id = p_flight
  on conflict (owner, cell) do nothing;
  insert into public.personal_airports (owner, airport_ident, first_flight_id, first_time)
  select distinct on (v.airport_ident) p_pilot, v.airport_ident, v.flight_id, v.visited_at
  from public.flight_visits v where v.flight_id = p_flight
  order by v.airport_ident, v.visited_at
  on conflict (owner, airport_ident) do nothing;
$$;
revoke execute on function public.add_crew_flight_to_map(uuid, uuid) from public, anon, authenticated;

-- Unambiguous 6-character codes (no 0/O, 1/I/L).
create function public.new_crew_code() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', (get_byte(b, i) % 31) + 1, 1), '')
  from (select extensions.gen_random_bytes(6) as b) r, generate_series(0, 5) i;
$$;
revoke execute on function public.new_crew_code() from public, anon, authenticated;

-- Uploader: get a code for the crew member to enter. Valid 7 days; a new code replaces the old one.
create function public.create_crew_invite(p_flight uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
begin
  if not exists (select 1 from public.flights where id = p_flight and owner = auth.uid() and status in ('scored', 'flagged')) then
    raise exception 'Only a scored flight you uploaded can have crew.';
  end if;
  if exists (select 1 from public.flight_crew where flight_id = p_flight) then
    raise exception 'This flight already has its crew member.';
  end if;
  delete from public.crew_invites where flight_id = p_flight or expires_at < now();
  loop
    v_code := public.new_crew_code();
    exit when not exists (select 1 from public.crew_invites where code = v_code);
  end loop;
  insert into public.crew_invites (code, flight_id, expires_at) values (v_code, p_flight, now() + interval '7 days');
  return v_code;
end $$;

-- Crew member: enter the code to join the flight.
create function public.accept_crew_invite(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.crew_invites;
  v_f public.flights;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into v_inv from public.crew_invites where code = upper(regexp_replace(p_code, '\s', '', 'g')) and expires_at > now();
  if v_inv.code is null then raise exception 'That crew code isn''t valid or has expired. Ask the pilot for a new one.'; end if;
  select * into v_f from public.flights where id = v_inv.flight_id for update;
  if v_f.owner = auth.uid() then raise exception 'You uploaded this flight, so you''re already on it.'; end if;
  if exists (select 1 from public.flight_crew where flight_id = v_f.id) then
    raise exception 'This flight already has its crew member.';
  end if;
  if exists (
    select 1 from public.flight_pilots fp
    join public.flights g on g.id = fp.flight_id
    where fp.pilot = auth.uid() and g.id <> v_f.id and g.status in ('scored', 'flagged')
      and g.started_at < v_f.ended_at and g.ended_at > v_f.started_at
  ) then
    raise exception 'You already have a flight at that time, so you can''t also be crew on this one.';
  end if;
  insert into public.flight_crew (flight_id, member) values (v_f.id, auth.uid());
  delete from public.crew_invites where code = v_inv.code;
  -- The map and stamps update straight away, so the reveal can play; the worker rescores points.
  -- Like an upload, only what wasn't on the pilot's map before counts as new.
  perform public.add_crew_flight_to_map(v_f.id, auth.uid());
  insert into public.jobs (kind, payload) values ('crew_changed', jsonb_build_object(
    'flight_id', v_f.id, 'owner', auth.uid(), 'from', v_f.started_at, 'to', v_f.ended_at));
  return v_f.id;
end $$;

-- Either pilot can take the crew member off the flight.
create function public.remove_crew(p_flight uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid;
  v_f public.flights;
begin
  select * into v_f from public.flights where id = p_flight;
  delete from public.flight_crew c where c.flight_id = p_flight and (c.member = auth.uid() or v_f.owner = auth.uid())
    returning c.member into v_member;
  if v_member is null then raise exception 'There''s no crew member on this flight you can remove.'; end if;
  perform public.rebuild_personal_cells(v_member);
  perform public.rebuild_personal_airports(v_member);
  insert into public.jobs (kind, payload) values ('crew_changed', jsonb_build_object(
    'flight_id', p_flight, 'owner', v_member, 'from', v_f.started_at, 'to', v_f.ended_at));
end $$;

revoke execute on function public.create_crew_invite(uuid) from public, anon;
revoke execute on function public.accept_crew_invite(text) from public, anon;
revoke execute on function public.remove_crew(uuid) from public, anon;
grant execute on function public.create_crew_invite(uuid) to authenticated;
grant execute on function public.accept_crew_invite(text) to authenticated;
grant execute on function public.remove_crew(uuid) to authenticated;

-- When a flight with crew is deleted, the crew member's map and points are rebuilt too.
create function public.before_flight_delete_crew() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.jobs (kind, payload)
  select 'crew_changed', jsonb_build_object('flight_id', old.id, 'owner', c.member, 'from', old.started_at, 'to', old.ended_at)
  from public.flight_crew c where c.flight_id = old.id;
  return old;
end $$;
create trigger flights_before_delete_crew before delete on public.flights
  for each row execute function public.before_flight_delete_crew();

-- Crew can see the flights they're on (with the uploader's display name), and
-- their reveal. RLS on flights stays owner-only; this is the crew's window.
create function public.my_crew_flights()
returns table (id uuid, status text, started_at timestamptz, hex_count integer, aircraft_class text, uploader_name text)
language sql stable security definer set search_path = '' as $$
  select f.id, f.status, f.started_at, f.hex_count, f.aircraft_class, p.display_name
  from public.flight_crew c
  join public.flights f on f.id = c.flight_id
  join public.profiles p on p.id = f.owner
  where c.member = auth.uid()
  order by f.started_at desc;
$$;
revoke execute on function public.my_crew_flights() from public, anon;
grant execute on function public.my_crew_flights() to authenticated;

-- The uploader's view of who is on their flights (crew display name only).
create function public.my_flight_crew()
returns table (flight_id uuid, crew_name text)
language sql stable security definer set search_path = '' as $$
  select c.flight_id, p.display_name
  from public.flight_crew c
  join public.flights f on f.id = c.flight_id and f.owner = auth.uid()
  join public.profiles p on p.id = c.member;
$$;
revoke execute on function public.my_flight_crew() from public, anon;
grant execute on function public.my_flight_crew() to authenticated;

alter table public.flight_crew enable row level security;
alter table public.crew_invites enable row level security;
-- No direct table access: everything goes through the functions above.

-- The reveal works for crew too: new hexes, stamps and totals are the viewer's own.
create or replace function public.my_flight_reveal(p_flight uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'flight', jsonb_build_object(
      'id', f.id, 'status', f.status, 'started_at', f.started_at, 'ended_at', f.ended_at,
      'airborne_sec', f.airborne_sec, 'airborne_km', f.airborne_km,
      'hex_count', f.hex_count, 'new_hex_count', f.new_hex_count, 'new_airport_count', f.new_airport_count,
      'aircraft_class', f.aircraft_class, 'flags', f.flags),
    'route', (select extensions.st_asgeojson(t.path)::jsonb from public.flight_tracks t where t.flight_id = f.id),
    'cells', coalesce((
      select jsonb_agg(jsonb_build_object(
          'cell', c.cell::text,
          'new', coalesce(pc.first_flight_id = f.id, false),
          'taken', tk.cell is not null,
          'taken_from', case when tk.cell is not null and pp.competitive_opt_in then pp.display_name end)
        order by c.first_time, c.cell)
      from public.flight_cells c
      left join public.personal_cells pc on pc.owner = auth.uid() and pc.cell = c.cell
      left join public.flight_takeovers tk on tk.flight_id = f.id and tk.cell = c.cell
      left join public.profiles pp on pp.id = tk.previous_holder
      where c.flight_id = f.id), '[]'::jsonb),
    'airports', coalesce((
      select jsonb_agg(jsonb_build_object(
          'ident', v.ident, 'name', a.name, 'lat', a.lat, 'lon', a.lon,
          'new', coalesce(pa.first_flight_id = f.id, false))
        order by v.first_at)
      from (select airport_ident as ident, min(visited_at) as first_at
            from public.flight_visits where flight_id = f.id group by airport_ident) v
      join public.airports a on a.ident = v.ident
      left join public.personal_airports pa on pa.owner = auth.uid() and pa.airport_ident = v.ident), '[]'::jsonb),
    'totals', jsonb_build_object(
      'hexes', (select count(*) from public.personal_cells where owner = auth.uid()),
      'airports', (select count(*) from public.personal_airports where owner = auth.uid()))
  )
  from public.flights f
  where f.id = p_flight
    and exists (select 1 from public.flight_pilots fp where fp.flight_id = f.id and fp.pilot = auth.uid());
$$;
