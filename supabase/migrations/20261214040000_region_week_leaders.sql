-- Top three of every region for a week or month in one call. With regions
-- across Alberta there are too many to ask one at a time. Same scoring as
-- area_ranking (region_standings): hexes held in the region at the end of the
-- period, ties to whoever's latest take was earliest.
create function public.region_leaders(p_period text, p_date date)
returns table (region_id text, place bigint, display_name text, title_style text, score numeric, is_me boolean, emblem jsonb, seed text)
language sql stable security definer set search_path = '' as $$
  with b as (select * from public.period_bounds(p_period, p_date)),
  held as (
    select distinct on (rc.cell) rc.cell, rc.holder, rc.at
    from b, public.ranked_changes rc
    where rc.season = to_char((b.p_to - interval '1 second') at time zone 'UTC', 'YYYY-MM') and rc.at < b.p_to
      and exists (select 1 from public.region_cells reg where reg.cell = rc.cell)
    order by rc.cell, rc.at desc, rc.seq desc
  ),
  t as (
    select reg.region_id, h.holder, count(*)::numeric as score, max(h.at) as reached
    from held h
    join public.region_cells reg on reg.cell = h.cell
    join public.profiles p on p.id = h.holder and p.competitive_opt_in
    group by reg.region_id, h.holder
  ),
  ranked as (
    select t.*, row_number() over (partition by t.region_id order by t.score desc, t.reached asc, t.holder) as place from t
  )
  select r.region_id, r.place, p.display_name, p.title_style, r.score, p.id = auth.uid(), p.emblem, md5(p.id::text)
  from ranked r join public.profiles p on p.id = r.holder
  where r.place <= 3
  order by r.region_id, r.place;
$$;
revoke execute on function public.region_leaders(text, date) from public, anon;
grant execute on function public.region_leaders(text, date) to authenticated;
