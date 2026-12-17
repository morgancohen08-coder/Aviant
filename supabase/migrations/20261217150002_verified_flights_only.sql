-- Verified flights only (Morgan, 17 Dec).
-- 1. A flight whose ADS-B track doesn't match is deleted by the worker; only
--    this row stays, so the pilot can see why (the red X page). No positions.
create table public.adsb_rejections (
  flight_id uuid primary key,
  owner uuid not null references public.profiles (id) on delete cascade,
  registration text not null,
  reason text not null,
  started_at timestamptz,
  created_at timestamptz not null default now()
);
create index adsb_rejections_owner on public.adsb_rejections (owner, created_at desc);
alter table public.adsb_rejections enable row level security;
create policy "own adsb rejections" on public.adsb_rejections for select
  using (owner = auth.uid());
create policy "dismiss own adsb rejections" on public.adsb_rejections for delete
  using (owner = auth.uid());
grant select, delete on public.adsb_rejections to authenticated;

-- 2. While the worker has an ADS-B provider it sets require_adsb_pass, and the
--    new-hexes and airports boards then count only flights ADS-B confirmed
--    (ranked, club, distance and days already follow the worker's rule).
--    The view keeps its name and column; it now lists every flight that
--    doesn't count.
create or replace view public.latest_adsb_failed as
  select f.id as flight_id
  from public.flights f
  left join lateral (
    select c.result from public.adsb_checks c
    where c.flight_id = f.id order by c.checked_at desc, c.id desc limit 1
  ) l on true
  where l.result = 'fail'
     or (coalesce((select (g.value #>> '{}')::boolean from public.game_settings g where g.key = 'require_adsb_pass'), false)
         and coalesce(l.result, 'none') <> 'pass');
revoke all on public.latest_adsb_failed from public, anon, authenticated;

-- 3. The app asks whether the rule is on (to explain "personal map only").
create or replace function public.adsb_required() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::boolean from public.game_settings where key = 'require_adsb_pass'), false);
$$;
grant execute on function public.adsb_required() to authenticated;
