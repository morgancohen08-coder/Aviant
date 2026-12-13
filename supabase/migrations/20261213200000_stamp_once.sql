-- A stamp drops only when a flight added the airport to the pilot's collection.
-- first_flight_id moves back when an older flight is uploaded later (upload order
-- never changes totals), so it can't say which upload unlocked the airport:
-- unlocked_by is set once, when the row is first created, and never moves.
-- No foreign key on purpose: if the unlocking flight is deleted, the airport stays
-- unlocked by it, so another flight's reveal never drops the stamp a second time.
alter table public.personal_airports add column unlocked_by uuid;
update public.personal_airports set unlocked_by = first_flight_id;

create function public.personal_airport_unlocked() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.unlocked_by := coalesce(new.unlocked_by, new.first_flight_id);
  return new;
end $$;
create trigger personal_airport_unlocked before insert on public.personal_airports
  for each row execute function public.personal_airport_unlocked();

-- Rebuilding (after a delete or a crew change) keeps who unlocked each airport
-- that is still in the collection.
create or replace function public.rebuild_personal_airports(p_owner uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare kept jsonb;
begin
  select coalesce(jsonb_object_agg(airport_ident, unlocked_by), '{}'::jsonb) into kept
    from public.personal_airports where owner = p_owner;
  delete from public.personal_airports where owner = p_owner;
  insert into public.personal_airports (owner, airport_ident, first_flight_id, first_time, unlocked_by)
  select distinct on (v.airport_ident) p_owner, v.airport_ident, v.flight_id, v.visited_at, (kept ->> v.airport_ident)::uuid
  from public.flight_visits v
  join public.flights f on f.id = v.flight_id and f.status in ('scored', 'flagged')
  join public.flight_pilots fp on fp.flight_id = f.id and fp.pilot = p_owner
  order by v.airport_ident, v.visited_at;
end $$;
revoke execute on function public.rebuild_personal_airports(uuid) from public, anon, authenticated;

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
          'new', coalesce(pa.unlocked_by = f.id, false))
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

