-- Seasons and days are Zulu (UTC) dates. The new-hexes board now defaults to UTC
-- (the time zone argument stays so the server config can pass it explicitly).
drop function public.leaderboard_new(text, text, text);
create function public.leaderboard_new(p_airport text, p_season text, p_tz text default 'UTC')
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
revoke execute on function public.leaderboard_new(text, text, text) from public, anon;
grant execute on function public.leaderboard_new(text, text, text) to authenticated;
