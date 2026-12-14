-- Home airport picker (Morgan): codes come only from this list, so every
-- home airport has the same format. Codes that start with what was typed come
-- first, bigger airports before smaller; from three letters, names and towns
-- match too (e.g. "Springbank"). Among the same size, nearer to p_lat/p_lon
-- comes first (Springbank, the launch testbed, unless the app passes another point).
create function public.search_airports(p_query text, p_limit int default 8, p_lat double precision default 51.1031, p_lon double precision default -114.374)
returns table (ident text, name text, municipality text, region text, type text)
language sql stable security definer set search_path = '' as $$
  with q as (select upper(trim(coalesce(p_query, ''))) as code, lower(trim(coalesce(p_query, ''))) as words)
  select a.ident, a.name, a.municipality, a.region, a.type
  from public.airports a, q
  where q.code <> '' and a.name not ilike '(duplicate)%'
    and (a.ident like q.code || '%'
         or (length(q.words) >= 3 and (lower(a.name) like '%' || q.words || '%' or lower(a.municipality) like q.words || '%')))
  order by (a.ident = q.code) desc,
           (a.ident like q.code || '%') desc,
           -- OurAirports' own codes for unlisted strips (CA-1234) after real ones
           (position('-' in a.ident) > 0),
           case a.type when 'large_airport' then 0 when 'medium_airport' then 1 when 'small_airport' then 2 else 3 end,
           a.geog operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint(coalesce(p_lon, -114.374), coalesce(p_lat, 51.1031)), 4326)::extensions.geography,
           a.ident
  limit least(greatest(coalesce(p_limit, 8), 1), 20);
$$;
revoke execute on function public.search_airports(text, int, double precision, double precision) from public, anon;
grant execute on function public.search_airports(text, int, double precision, double precision) to authenticated;
