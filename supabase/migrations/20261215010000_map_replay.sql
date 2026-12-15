-- Login replay (Morgan): when a pilot opens the map, it starts as the ranked
-- map looked when they last saw it, then the other pilots' aircraft fly what
-- they flew since and the hexes change hands as they pass.
--
-- What it shows is what the ranked map already shows (who holds which hex,
-- for pilots on the ranked maps), plus the order those pilots crossed their
-- hexes. Never a GPS track, a time of day, a registration or anyone off the
-- ranked maps. Blocked pilots (either way) and suspended pilots are left out.
-- Held, rejected and my own flights are never replayed.

alter table public.profiles add column map_seen_at timestamptz;

create function public.map_replay(p_season text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_now timestamptz := now();
  v_season text := coalesce(p_season, to_char(v_now at time zone 'UTC', 'YYYY-MM'));
  v_seen timestamptz;
  v_out jsonb;
begin
  if v_me is null then raise exception 'not signed in'; end if;
  if v_season !~ '^\d{4}-\d{2}$' then raise exception 'That month isn''t valid.'; end if;
  select map_seen_at into v_seen from public.profiles where id = v_me;
  -- First visit: nothing to replay yet.
  if v_seen is null then
    return jsonb_build_object('season', v_season, 'until', v_now, 'pilots', '[]'::jsonb, 'legs', '[]'::jsonb, 'before', '[]'::jsonb);
  end if;

  with
  -- Every change of hands this month, in the replay's own order.
  rc as (
    select r.cell, r.holder, r.at, row_number() over (order by r.at, r.seq) as ord
    from public.ranked_changes r where r.season = v_season
  ),
  -- Which flight each change came from.
  rcf as (
    select rc.*, dp.flight_id
    from rc join public.daily_points dp
      on dp.season = v_season and dp.owner = rc.holder and dp.cell = rc.cell and dp.earned_at = rc.at
  ),
  -- Flights scored since I last looked, by pilots I'm allowed to see on the ranked map.
  fresh as (
    select f.id as flight_id, fp.pilot
    from public.flights f
    join public.flight_pilots fp on fp.flight_id = f.id
    join public.profiles p on p.id = fp.pilot
    where f.status = 'scored' and f.processed_at > v_seen
      and fp.pilot <> v_me
      and not exists (select 1 from public.flight_pilots me where me.flight_id = f.id and me.pilot = v_me)
      and p.competitive_opt_in and p.suspended_at is null
      and not exists (select 1 from public.pilot_blocks b where (b.blocker = v_me and b.blocked = fp.pilot) or (b.blocker = fp.pilot and b.blocked = v_me))
      and exists (select 1 from public.daily_points dp where dp.season = v_season and dp.flight_id = f.id and dp.owner = fp.pilot)
    order by f.processed_at desc
    limit 40
  ),
  -- Each leg: the hexes the flight earned on the ranked map, in the order flown,
  -- with the replay order of the change it made (null if it didn't change hands).
  steps as (
    select fr.flight_id, fr.pilot, fc.cell, fc.first_time,
           (select rcf.ord from rcf where rcf.flight_id = fr.flight_id and rcf.holder = fr.pilot and rcf.cell = fc.cell) as ord
    from fresh fr
    join public.flight_cells fc on fc.flight_id = fr.flight_id
    where exists (select 1 from public.daily_points dp where dp.season = v_season and dp.owner = fr.pilot and dp.cell = fc.cell and dp.flight_id = fr.flight_id)
  ),
  legs as (
    select s.flight_id, s.pilot, min(s.first_time) as began,
           jsonb_agg(jsonb_build_object('c', s.cell::text, 'o', s.ord) order by s.first_time, s.cell) as cells
    from steps s group by s.flight_id, s.pilot
  ),
  -- Changes that came from these flights; the map before is every other change.
  replayed as (
    select rcf.ord from rcf join fresh fr on fr.flight_id = rcf.flight_id and fr.pilot = rcf.holder
  ),
  touched as (select distinct cell from steps where ord is not null),
  -- Each touched hex as it stood before: the latest change not being replayed.
  before as (
    select distinct on (rc.cell) rc.cell, rc.holder, rc.ord
    from rc join touched t on t.cell = rc.cell
    where rc.ord not in (select ord from replayed)
    order by rc.cell, rc.ord desc
  ),
  who as (
    select l.pilot, dense_rank() over (order by l.pilot) - 1 as k from (select distinct pilot from legs) l
  )
  select jsonb_build_object(
    'season', v_season,
    'until', v_now,
    'pilots', coalesce((
      select jsonb_agg(jsonb_build_object('k', w.k, 'seed', md5(p.id::text), 'name', p.display_name, 'emblem', p.emblem) order by w.k)
      from who w join public.profiles p on p.id = w.pilot), '[]'::jsonb),
    -- Legs in the order they were flown. No times: only the order.
    'legs', coalesce((
      select jsonb_agg(jsonb_build_object('pilot', w.k, 'cells', l.cells) order by l.began, w.k)
      from legs l join who w on w.pilot = l.pilot), '[]'::jsonb),
    'before', coalesce((
      select jsonb_agg(jsonb_build_object('c', b.cell::text, 'mine', b.holder = v_me, 'o', b.ord))
      from before b), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;
revoke execute on function public.map_replay(text) from public, anon;
grant execute on function public.map_replay(text) to authenticated;

-- The replay has been watched (or skipped) up to p_until (the 'until' it returned).
create function public.mark_map_seen(p_until timestamptz default null) returns void
language sql security definer set search_path = '' as $$
  update public.profiles
  set map_seen_at = least(coalesce(p_until, now()), now())
  where id = auth.uid() and (map_seen_at is null or map_seen_at < least(coalesce(p_until, now()), now()));
$$;
revoke execute on function public.mark_map_seen(timestamptz) from public, anon;
grant execute on function public.mark_map_seen(timestamptz) to authenticated;
