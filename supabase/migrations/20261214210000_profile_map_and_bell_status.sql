-- Personal map on profiles (Morgan), and one call for the bell and messages dot.
--
-- A pilot's personal map (hexes flown and airports visited, never routes,
-- times or registrations) shows on their profile only when they turn on
-- "Show my map on my profile" (off by default, principle 5), and only to
-- pilots who may see their posts (approved followers on a private account).

alter table public.profiles add column share_map boolean not null default false;
grant update (share_map) on public.profiles to authenticated;

create function public.pilot_map(p_seed text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into p from public.profiles where md5(id::text) = p_seed;
  if p.id is null or not (p.id = auth.uid() or (p.share_map and public.can_view_posts(auth.uid(), p.id))) then
    return jsonb_build_object('shared', false);
  end if;
  return jsonb_build_object(
    'shared', true,
    'cells', coalesce((select jsonb_agg(c.cell::text) from public.personal_cells c where c.owner = p.id), '[]'::jsonb),
    'airports', coalesce((select jsonb_agg(jsonb_build_object('ident', a.ident, 'lat', a.lat, 'lon', a.lon) order by a.ident)
                          from public.personal_airports pa join public.airports a on a.ident = pa.airport_ident
                          where pa.owner = p.id), '[]'::jsonb));
end $$;

-- One light call for the app's minute-by-minute check: the bell and the unread-messages dot.
create function public.bell_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('notifications', public.unread_notifications(), 'messages', public.unread_messages());
$$;

do $$
declare f text;
begin
  foreach f in array array['pilot_map(text)', 'bell_status()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
