-- My hexes (Morgan): your ranked month at a glance. Hexes held now, hex-days
-- so far and per Zulu day, where you stand on the month's hex-days board,
-- and the hexes you recently gained and lost. Your own rows only: a lost hex
-- never names who took it.

create index if not exists region_cells_cell on public.region_cells (cell);

create function public.my_hexes(p_season text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_season text := coalesce(p_season, to_char(now() at time zone 'UTC', 'YYYY-MM'));
  v_start timestamptz;
  v_end timestamptz;
  v_until timestamptz;
  v_out jsonb;
begin
  if v_me is null then raise exception 'not signed in'; end if;
  if v_season !~ '^\d{4}-\d{2}$' then raise exception 'That month isn''t valid.'; end if;
  v_start := (v_season || '-01')::date::timestamp at time zone 'UTC';
  v_end := ((v_season || '-01')::date + interval '1 month')::timestamp at time zone 'UTC';
  v_until := least(v_end, now());

  with h as (
    select * from public.ranked_holdings(v_season) where holder = v_me
  ),
  -- Every holding of every pilot, to find when someone else took a hex from me.
  seq as (
    select rc.cell, rc.holder, rc.at,
           lead(rc.holder) over (partition by rc.cell order by rc.at, rc.seq) as next_holder,
           lead(rc.at) over (partition by rc.cell order by rc.at, rc.seq) as next_at
    from public.ranked_changes rc
    where rc.season = v_season and rc.cell in (select cell from h)
  ),
  events as (
    select 'gained' as kind, s.at, s.cell from seq s where s.holder = v_me
    union all
    select 'lost', s.next_at, s.cell from seq s where s.holder = v_me and s.next_holder is not null and s.next_holder <> v_me
  ),
  days as (
    select d::date as day, d as day_from, least(d + interval '1 day', v_until) as day_to
    from generate_series(v_start, v_until - interval '1 microsecond', interval '1 day') d
  ),
  daily as (
    select dy.day,
           -- (least/greatest skip nulls, so the empty side of the join must be filtered out)
           round(coalesce(sum(extract(epoch from least(h.held_to, dy.day_to) - greatest(h.held_from, dy.day_from))) filter (where h.cell is not null), 0) / 86400.0, 2) as hex_days,
           count(distinct h.cell) filter (where h.held_from <= dy.day_to and h.held_to >= dy.day_to) as held
    from days dy
    left join h on h.held_from < dy.day_to and h.held_to > dy.day_from
    group by dy.day
  ),
  board as (
    select x.owner, x.hex_days, rank() over (order by x.hex_days desc) as place
    from public.hex_days_held(v_season, v_start, v_end) x
  )
  select jsonb_build_object(
    'season', v_season,
    'opted_in', coalesce((select competitive_opt_in from public.profiles where id = v_me), false),
    'held_now', (select count(*) from h where h.held_to >= v_until),
    'held_in_regions', (select count(*) from h where h.held_to >= v_until and exists (select 1 from public.region_cells r where r.cell = h.cell)),
    'hex_days', (select round(coalesce(sum(extract(epoch from h.held_to - h.held_from)), 0) / 86400.0, 1) from h),
    'place', (select place from board where owner = v_me),
    'pilots', (select count(*) from board),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'hex_days', hex_days, 'held', held) order by day) from daily), '[]'::jsonb),
    -- Gains and losses grouped by Zulu day and region, newest first.
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object('kind', g.kind, 'day', g.day, 'hexes', g.hexes, 'region', g.region) order by g.day desc, g.kind, g.region nulls last)
      from (
        select e.kind, e.day, e.region, count(*) as hexes
        from (
          select ev.kind, (ev.at at time zone 'UTC')::date as day,
                 (select rg.name from public.region_cells r join public.regions rg on rg.id = r.region_id where r.cell = ev.cell limit 1) as region
          from events ev
        ) e
        group by e.kind, e.day, e.region
        order by e.day desc
        limit 12
      ) g), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;
revoke execute on function public.my_hexes(text) from public, anon;
grant execute on function public.my_hexes(text) to authenticated;
