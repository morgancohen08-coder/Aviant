-- Feed filters (Morgan): Recent (everything you may see), Near me (routes that
-- passed within 50 NM of your home airport) and Mine. Who may see a post is
-- unchanged: can_view_posts still decides.
drop function public.feed(text, timestamptz, int, uuid);

create function public.feed(p_seed text default null, p_before timestamptz default null, p_limit int default 20, p_post uuid default null, p_scope text default 'all')
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row order by (row->>'published_at')::timestamptz desc, row->>'id'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', p.id,
      'seed', md5(a.id::text), 'display_name', a.display_name, 'emblem', a.emblem, 'title_id', a.title_id,
      'is_mine', p.author = auth.uid(),
      'hidden', p.hidden_at is not null,
      'caption', p.caption, 'show_map', p.show_map,
      'photos', (select coalesce(jsonb_agg(jsonb_build_object(
                    'path', p.id || '/' || n || '.jpg',
                    'w', (p.photo_sizes -> n ->> 'w')::int, 'h', (p.photo_sizes -> n ->> 'h')::int) order by n), '[]'::jsonb)
                 from generate_series(0, p.photo_count - 1) n),
      'published_at', p.published_at,
      'flight', jsonb_build_object(
        -- The Zulu day only, never the time.
        'day', to_char(f.started_at at time zone 'UTC', 'YYYY-MM-DD'),
        'airborne_km', f.airborne_km, 'airborne_sec', f.airborne_sec, 'hexes', f.hex_count,
        'airports', case when p.show_map then coalesce((
          select jsonb_agg(v.airport_ident order by v.first_at)
          from (select airport_ident, min(visited_at) as first_at from public.flight_visits where flight_id = f.id group by airport_ident) v), '[]'::jsonb) end),
      'route', case when p.show_map then (select extensions.st_asgeojson(t.path, 5)::jsonb -> 'coordinates' from public.flight_tracks t where t.flight_id = f.id) end,
      'cells', case when p.show_map then (select coalesce(jsonb_agg(c.cell::text), '[]'::jsonb) from public.flight_cells c where c.flight_id = f.id) end
    ) as row
    from public.posts p
    join public.profiles a on a.id = p.author
    join public.flights f on f.id = p.flight_id and f.status = 'scored'
    where auth.uid() is not null
      and p.published_at is not null
      and (p.author = auth.uid() or (p.hidden_at is null and a.suspended_at is null))
      -- Still on the flight (a crew member who left it loses the post from view).
      and exists (select 1 from public.flight_pilots fp where fp.flight_id = p.flight_id and fp.pilot = p.author)
      and public.can_view_posts(auth.uid(), p.author)
      and (p_post is null or p.id = p_post)
      and (p_seed is null or md5(p.author::text) = p_seed)
      and (p_before is null or p.published_at < p_before)
      and (coalesce(p_scope, 'all') = 'all'
        or (p_scope = 'mine' and p.author = auth.uid())
        -- Near me: the route passed within 50 NM of my home airport. Only posts
        -- that show their route, so a hidden route never gives away where it went.
        or (p_scope = 'near' and p.show_map and exists (
              select 1 from public.flight_tracks t, public.profiles me
              join public.airports h on h.ident = me.home_airport
              where me.id = auth.uid() and t.flight_id = f.id
                and extensions.st_dwithin(t.path::extensions.geography, h.geog, 92600))))
    order by p.published_at desc, p.id
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ) s;
$$;
revoke execute on function public.feed(text, timestamptz, int, uuid, text) from public, anon;
grant execute on function public.feed(text, timestamptz, int, uuid, text) to authenticated;

-- The reveal offers "Add caption" and "Add photos" only while the flight has no post of yours.
create function public.flight_post(p_flight uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.posts p
  where p.author = auth.uid() and p.flight_id = p_flight and p.published_at is not null;
$$;
revoke execute on function public.flight_post(uuid) from public, anon;
grant execute on function public.flight_post(uuid) to authenticated;
