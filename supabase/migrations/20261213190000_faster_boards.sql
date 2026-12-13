-- Faster boards (found with npm run load): new hexes and new airports checked
-- every row's latest ADS-B result one call at a time (1.4 s for 140k hexes).
-- The flights whose latest check failed are now found once and anti-joined
-- (under 40 ms for the same data). Same results.
create or replace view public.latest_adsb_failed as
  select l.flight_id from (
    select distinct on (c.flight_id) c.flight_id, c.result
    from public.adsb_checks c
    order by c.flight_id, c.checked_at desc
  ) l
  where l.result = 'fail';
revoke all on public.latest_adsb_failed from public, anon, authenticated;

-- Period boards look up first times in a range.
create index if not exists personal_cells_first_time on public.personal_cells (first_time);

create or replace function public.pilot_scores(p_category text, p_from timestamptz, p_to timestamptz)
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
      with failed as (select x.flight_id from public.latest_adsb_failed x)
      select pc.owner, count(*)::numeric from public.personal_cells pc
      where pc.first_time >= p_from and pc.first_time < p_to
        and not exists (select 1 from failed f where f.flight_id = pc.first_flight_id)
      group by pc.owner;
  elsif p_category = 'airports' then
    return query
      with failed as (select x.flight_id from public.latest_adsb_failed x)
      select pa.owner, count(*)::numeric from public.personal_airports pa
      where pa.first_time >= p_from and pa.first_time < p_to
        and not exists (select 1 from failed f where f.flight_id = pa.first_flight_id)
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
revoke execute on function public.pilot_scores(text, timestamptz, timestamptz) from public, anon, authenticated;
