-- Milestone rewards (titles and banner frames) and lifetime totals on the profile.
-- Rewards are cosmetic and can't be bought. The list mirrors
-- packages/core/src/rewards.ts (a test keeps them in step).

create table public.rewards (
  id text primary key,
  kind text not null check (kind in ('title', 'frame')),
  milestone text not null,
  stat text not null,
  threshold numeric not null
);
alter table public.rewards enable row level security;
create policy "rewards are public" on public.rewards for select using (true);
grant select on public.rewards to authenticated;

insert into public.rewards (id, kind, milestone, stat, threshold) values
  ('aviator', 'title', 'logbook-1', 'flights', 1),
  ('navigator', 'title', 'explorer-100', 'hexes', 100),
  ('globetrotter', 'title', 'stamps-10', 'airports', 10),
  ('first-officer', 'title', 'logbook-10', 'flights', 10),
  ('pathfinder', 'title', 'explorer-500', 'hexes', 500),
  ('old-hand', 'title', 'seasons-12', 'months_flown', 12),
  ('captain', 'title', 'logbook-50', 'flights', 50),
  ('cartographer', 'title', 'explorer-1000', 'hexes', 1000),
  ('trusted-crew', 'title', 'crew-10', 'crew_flights', 10),
  ('map-maker', 'title', 'rival-100', 'takeovers', 100),
  ('senior-captain', 'title', 'logbook-100', 'flights', 100),
  ('ambassador', 'title', 'stamps-50', 'airports', 50),
  ('bronze-wings', 'frame', 'explorer-25', 'hexes', 25),
  ('passport', 'frame', 'stamps-10', 'airports', 10),
  ('club-colours', 'frame', 'club-1', 'in_club', 1),
  ('silver-wings', 'frame', 'explorer-250', 'hexes', 250),
  ('four-seasons', 'frame', 'seasons-12', 'months_flown', 12),
  ('gold-wings', 'frame', 'explorer-1000', 'hexes', 1000);

-- What the pilot wears. Not writable directly: only through equip_reward.
alter table public.profiles add column title_id text references public.rewards (id),
                            add column frame_id text references public.rewards (id);

-- Lifetime totals: the old counts plus hours, days and nautical miles flown.
-- Shown only to the pilot; nothing ranks hours (principle 1).
create or replace function public.my_progress() returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select f.* from public.flights f
    join public.flight_pilots fp on fp.flight_id = f.id and fp.pilot = auth.uid()
    where f.status in ('scored', 'flagged')
  )
  select jsonb_build_object(
    'flights', (select count(*) from mine),
    'hexes', (select count(*) from public.personal_cells where owner = auth.uid()),
    'airports', (select count(*) from public.personal_airports where owner = auth.uid()),
    'months_flown', (select count(distinct to_char(started_at at time zone 'UTC', 'YYYY-MM')) from mine),
    'km', coalesce((select round(sum(airborne_km)::numeric) from mine), 0),
    'takeovers', (select count(*) from public.flight_takeovers t join mine on mine.id = t.flight_id),
    'regions', (select count(distinct rc.region_id) from public.region_cells rc
                join public.personal_cells pc on pc.cell = rc.cell and pc.owner = auth.uid()),
    'crew_flights', (select count(*) from public.flight_crew where member = auth.uid()),
    'in_club', exists (select 1 from public.team_members where member = auth.uid() and left_at is null),
    'hours', coalesce((select round(sum(airborne_sec)::numeric / 3600, 1) from mine), 0),
    'days_flown', (select count(distinct (started_at at time zone 'UTC')::date) from mine),
    'first_flight', (select min(started_at) from mine)
  );
$$;

create function public.reward_unlocked(p_stats jsonb, p_reward text) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.rewards r where r.id = p_reward and
      case when jsonb_typeof(p_stats -> r.stat) = 'boolean' then (case when (p_stats ->> r.stat)::boolean then 1 else 0 end)
           else coalesce((p_stats ->> r.stat)::numeric, 0) end >= r.threshold
  );
$$;

-- Wear a title and a frame (null takes it off). Checked against the pilot's own progress.
create function public.equip_reward(p_title text, p_frame text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_stats jsonb := public.my_progress();
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_title is not null and (not public.reward_unlocked(v_stats, p_title) or (select kind from public.rewards where id = p_title) <> 'title') then
    raise exception 'That title is still locked.';
  end if;
  if p_frame is not null and (not public.reward_unlocked(v_stats, p_frame) or (select kind from public.rewards where id = p_frame) <> 'frame') then
    raise exception 'That frame is still locked.';
  end if;
  update public.profiles set title_id = p_title, frame_id = p_frame where id = auth.uid();
end $$;

revoke execute on function public.equip_reward(text, text) from public, anon;
grant execute on function public.equip_reward(text, text) to authenticated;
revoke execute on function public.reward_unlocked(jsonb, text) from public, anon;
grant execute on function public.reward_unlocked(jsonb, text) to authenticated;
