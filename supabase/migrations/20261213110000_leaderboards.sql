-- Leaderboards: one function for pilot and club boards, several categories,
-- over the last 7 days, this month (Zulu) or all time.
--
-- Safety (principles 1 and 4): there is no "most hours" board. "Days flown"
-- counts at most one per Zulu day, so a long day counts the same as a short one,
-- and "distance" is the tapered, class-weighted distance from scoring, which
-- stops counting after 4-5 airborne hours in any 12.

-- Months touched by a period, for the per-month scoring tables.
create function public.seasons_between(p_from timestamptz, p_to timestamptz)
returns setof text language sql immutable set search_path = '' as $$
  select to_char(m, 'YYYY-MM')
  from generate_series(date_trunc('month', p_from at time zone 'UTC'), (p_to - interval '1 second') at time zone 'UTC', interval '1 month') m;
$$;

-- Every opted-in pilot's score in one category over [p_from, p_to).
create function public.pilot_scores(p_category text, p_from timestamptz, p_to timestamptz)
returns table (owner uuid, value numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_category = 'hex_days' then
    return query
      select x.owner, round(sum(x.hex_days), 1)
      from public.seasons_between(p_from, p_to) s, lateral public.hex_days_held(s, p_from, p_to) x
      group by x.owner;
  elsif p_category = 'new_hexes' then
    return query
      select pc.owner, count(*)::numeric from public.personal_cells pc
      where pc.first_time >= p_from and pc.first_time < p_to and public.flight_not_failed(pc.first_flight_id)
      group by pc.owner;
  elsif p_category = 'airports' then
    return query
      select pa.owner, count(*)::numeric from public.personal_airports pa
      where pa.first_time >= p_from and pa.first_time < p_to and public.flight_not_failed(pa.first_flight_id)
      group by pa.owner;
  elsif p_category = 'distance' then
    return query
      select d.owner, round(sum(d.points), 1) from public.daily_distance d
      where d.day >= (p_from at time zone 'UTC')::date and d.day < (p_to at time zone 'UTC')::date + 1
      group by d.owner;
  elsif p_category = 'days_flown' then
    return query
      select d.owner, count(distinct d.day)::numeric from public.daily_distance d
      where d.day >= (p_from at time zone 'UTC')::date and d.day < (p_to at time zone 'UTC')::date + 1
      group by d.owner;
  elsif p_category = 'crowns' then
    return query
      select b.owner, sum(b.bonus) from public.seasons_between(p_from, p_to) s, lateral public.season_crown_bonus(s) b
      group by b.owner;
  else
    raise exception 'Unknown leaderboard category %', p_category;
  end if;
end $$;

create function public.leaderboard(p_board text, p_category text, p_period text, p_scope text default 'all')
returns table (rank bigint, name text, value numeric, is_me boolean, emblem jsonb, seed text, members bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_to timestamptz := now();
  v_from timestamptz;
  v_home text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  v_from := case p_period
    when '7d' then v_to - interval '7 days'
    when 'month' then date_trunc('month', v_to at time zone 'UTC') at time zone 'UTC'
    when 'all' then timestamptz '2020-01-01 00:00Z'
  end;
  if v_from is null then raise exception 'Unknown period %', p_period; end if;
  if p_category = 'crowns' and p_period = '7d' then
    raise exception 'Crowns are counted by month. Pick this month or all time.';
  end if;

  if p_board = 'pilots' then
    select home_airport into v_home from public.profiles where id = auth.uid();
    return query
      select rank() over (order by s.value desc), p.display_name, s.value, p.id = auth.uid(), p.emblem, md5(p.id::text), null::bigint
      from public.pilot_scores(p_category, v_from, v_to) s
      join public.profiles p on p.id = s.owner and p.competitive_opt_in
      where s.value > 0 and (p_scope = 'all' or p.home_airport = v_home)
      order by s.value desc, p.display_name
      limit 100;
  elsif p_board = 'clubs' then
    if p_category = 'hex_days' then
      -- The club map: hexes a club holds (this month), or the sum of month-end holdings (all time).
      return query
        select rank() over (order by count(c.cell) desc), t.name, count(c.cell)::numeric,
               t.id = (select team_id from public.team_members where member = auth.uid() and left_at is null),
               null::jsonb, null::text,
               (select count(*) from public.team_members m where m.team_id = t.id and m.left_at is null)
        from public.club_cells c join public.teams t on t.id = c.team_id
        where c.season in (select public.seasons_between(v_from, v_to))
        group by t.id, t.name
        order by 3 desc, 2
        limit 100;
    else
      -- Other categories: the sum of the club's current members' scores since they joined.
      return query
        with s as (select * from public.pilot_scores(p_category, v_from, v_to))
        select rank() over (order by sum(s.value) desc), t.name, sum(s.value),
               t.id = (select team_id from public.team_members where member = auth.uid() and left_at is null),
               null::jsonb, null::text,
               (select count(*) from public.team_members m2 where m2.team_id = t.id and m2.left_at is null)
        from public.team_members m
        join public.teams t on t.id = m.team_id
        join s on s.owner = m.member
        join public.profiles p on p.id = m.member and p.competitive_opt_in
        where m.left_at is null
        group by t.id, t.name
        having sum(s.value) > 0
        order by 3 desc, 2
        limit 100;
    end if;
  else
    raise exception 'Unknown board %', p_board;
  end if;
end $$;

revoke execute on function public.seasons_between(timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.pilot_scores(text, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.leaderboard(text, text, text, text) from public, anon;
grant execute on function public.leaderboard(text, text, text, text) to authenticated;
