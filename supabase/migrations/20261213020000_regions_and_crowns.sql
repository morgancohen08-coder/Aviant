-- Regions and crowns. Area regions (hand-drawn in config, synced by the worker)
-- are crowned by points earned in their hexes; airports are crowned by
-- distinct Zulu days with a landing. Weekly crowns (Monday 00:00Z) earn a
-- modest bonus on the crowns board; monthly crowns are titles only.

create table public.regions (
  id text primary key,
  name text not null,
  updated_at timestamptz not null default now()
);
create table public.region_cells (
  region_id text not null references public.regions (id) on delete cascade,
  cell bigint not null,
  primary key (region_id, cell)
);
create index region_cells_cell on public.region_cells (cell);

-- Values the database needs from the TypeScript config, synced by the worker.
create table public.game_settings (
  key text primary key,
  value jsonb not null
);

alter table public.profiles
  add column title_style text not null default 'neutral' check (title_style in ('king', 'queen', 'neutral'));
grant update (title_style) on public.profiles to authenticated;

-- Ranking in an area region over [p_from, p_to): points from daily_points in
-- the region's hexes (class weights and the taper already applied there;
-- ADS-B fails already excluded). Ties: whoever reached the total first.
create function public.area_ranking(p_region text, p_from timestamptz, p_to timestamptz)
returns table (owner uuid, score numeric, reached timestamptz, place bigint)
language sql stable security definer set search_path = '' as $$
  select t.owner, t.score, t.reached, row_number() over (order by t.score desc, t.reached asc, t.owner)
  from (
    select dp.owner, sum(dp.points) as score, max(dp.earned_at) as reached
    from public.daily_points dp
    join public.region_cells rc on rc.cell = dp.cell and rc.region_id = p_region
    join public.profiles p on p.id = dp.owner and p.competitive_opt_in
    where dp.earned_at >= p_from and dp.earned_at < p_to
    group by dp.owner
  ) t;
$$;

-- Ranking at an airport over [p_from, p_to): distinct Zulu days with a landing
-- (or a full stop) there. Circuits and touch-and-goes add nothing. Ties: whoever
-- reached that number of days first.
create function public.airport_ranking(p_ident text, p_from timestamptz, p_to timestamptz)
returns table (owner uuid, score numeric, reached timestamptz, place bigint)
language sql stable security definer set search_path = '' as $$
  select t.owner, t.score, t.reached, row_number() over (order by t.score desc, t.reached asc, t.owner)
  from (
    select d.owner, count(*)::numeric as score, max(d.first_landing) as reached
    from (
      select f.owner, (v.visited_at at time zone 'UTC')::date as day, min(v.visited_at) as first_landing
      from public.flight_visits v
      join public.flights f on f.id = v.flight_id and f.status = 'scored' and public.flight_not_failed(f.id)
      join public.profiles p on p.id = f.owner and p.competitive_opt_in
      where v.airport_ident = p_ident and v.kind in ('landing', 'stop')
        and v.visited_at >= p_from and v.visited_at < p_to
      group by f.owner, day
    ) d
    group by d.owner
  ) t;
$$;
revoke execute on function public.area_ranking(text, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.airport_ranking(text, timestamptz, timestamptz) from public, anon, authenticated;

-- Period bounds: 'week' = Monday 00:00Z of the week containing p_date; 'month' = that Zulu month.
create function public.period_bounds(p_period text, p_date date, out p_from timestamptz, out p_to timestamptz)
language sql immutable set search_path = '' as $$
  select case p_period when 'week' then (date_trunc('week', p_date::timestamp) at time zone 'UTC')
                       else (date_trunc('month', p_date::timestamp) at time zone 'UTC') end,
         case p_period when 'week' then (date_trunc('week', p_date::timestamp) at time zone 'UTC') + interval '7 days'
                       else (date_trunc('month', p_date::timestamp) at time zone 'UTC') + interval '1 month' end;
$$;

-- Standings for a region ('area' id or airport ident) in a week or month.
-- The app shows the title for places 1 to 3 in each pilot's chosen form.
create function public.region_standings(p_kind text, p_id text, p_period text, p_date date)
returns table (place bigint, display_name text, title_style text, score numeric, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select r.place, p.display_name, p.title_style, r.score, p.id = auth.uid()
  from public.period_bounds(p_period, p_date) b,
       lateral (select * from public.area_ranking(p_id, b.p_from, b.p_to) where p_kind = 'area'
                union all
                select * from public.airport_ranking(p_id, b.p_from, b.p_to) where p_kind = 'airport') r
  join public.profiles p on p.id = r.owner
  order by r.place;
$$;
revoke execute on function public.region_standings(text, text, text, date) from public, anon;
grant execute on function public.region_standings(text, text, text, date) to authenticated;

-- Weekly crown bonus per pilot for weeks that have ended and whose Monday is in
-- the season. A region or airport counts only when enough pilots competed there that week.
create function public.season_crown_bonus(p_season text)
returns table (owner uuid, bonus numeric, crowns bigint)
language sql stable security definer set search_path = '' as $$
  with weeks as (
    select w as w_from, w + interval '7 days' as w_to
    from generate_series(
      date_trunc('week', (p_season || '-01')::timestamp) at time zone 'UTC',
      ((p_season || '-01')::date + interval '1 month')::timestamp at time zone 'UTC' - interval '1 second',
      interval '7 days') w
    where to_char(w at time zone 'UTC', 'YYYY-MM') = p_season and w + interval '7 days' <= now()
  ),
  settings as (
    select coalesce((select value from public.game_settings where key = 'weekly_bonus'), '[3,2,1]'::jsonb) as bonus,
           coalesce((select (value #>> '{}')::int from public.game_settings where key = 'min_contenders'), 2) as min_contenders
  ),
  placings as (
    select r.owner, r.place
    from weeks, public.regions reg,
         lateral (select x.*, count(*) over () as contenders from public.area_ranking(reg.id, weeks.w_from, weeks.w_to) x) r,
         settings
    where r.contenders >= settings.min_contenders
    union all
    select r.owner, r.place
    from weeks,
         lateral (select distinct v.airport_ident from public.flight_visits v
                  where v.kind in ('landing', 'stop') and v.visited_at >= weeks.w_from and v.visited_at < weeks.w_to) a,
         lateral (select x.*, count(*) over () as contenders from public.airport_ranking(a.airport_ident, weeks.w_from, weeks.w_to) x) r,
         settings
    where r.contenders >= settings.min_contenders
  )
  select pl.owner, sum((s.bonus ->> (pl.place - 1)::int)::numeric), count(*)
  from placings pl, settings s
  where pl.place <= jsonb_array_length(s.bonus)
  group by pl.owner;
$$;
revoke execute on function public.season_crown_bonus(text) from public, anon, authenticated;

-- Board 5: crown bonus points this season, for pilots based at an airport.
create function public.leaderboard_crowns(p_airport text, p_season text)
returns table (rank bigint, display_name text, bonus numeric, crowns bigint, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by b.bonus desc), p.display_name, b.bonus, b.crowns, p.id = auth.uid()
  from public.season_crown_bonus(p_season) b
  join public.profiles p on p.id = b.owner
  where p.home_airport = p_airport and p.competitive_opt_in
  order by 3 desc, 2;
$$;
revoke execute on function public.leaderboard_crowns(text, text) from public, anon;
grant execute on function public.leaderboard_crowns(text, text) to authenticated;

alter table public.regions enable row level security;
alter table public.region_cells enable row level security;
alter table public.game_settings enable row level security;
create policy "regions are public" on public.regions for select to authenticated using (true);
create policy "region cells are public" on public.region_cells for select to authenticated using (true);
