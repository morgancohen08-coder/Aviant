-- Milestone 7: the post-flight reveal. One call returns everything the screen
-- animates: the pilot's own route, the hexes in the order they were first
-- crossed (new to the pilot or not), takeovers with the previous holder's
-- display name, airports visited (new stamps or not) and the pilot's totals.
--
-- Only the flight's owner gets anything back. A previous holder's name is
-- shown only while that pilot is still opted in to the boards; otherwise
-- the screen says "another pilot".

create function public.my_flight_reveal(p_flight uuid)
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
      left join public.personal_cells pc on pc.owner = f.owner and pc.cell = c.cell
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
      left join public.personal_airports pa on pa.owner = f.owner and pa.airport_ident = v.ident), '[]'::jsonb),
    'totals', jsonb_build_object(
      'hexes', (select count(*) from public.personal_cells where owner = f.owner),
      'airports', (select count(*) from public.personal_airports where owner = f.owner))
  )
  from public.flights f
  where f.id = p_flight and f.owner = auth.uid();
$$;
revoke execute on function public.my_flight_reveal(uuid) from public, anon;
grant execute on function public.my_flight_reveal(uuid) to authenticated;
