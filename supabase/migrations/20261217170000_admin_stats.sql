-- Private stats page for the operator (`/admin` in the app).
--
-- Only accounts in public.admins can read it, checked here on the server; the
-- app only hides the link. Nobody can become an admin from the app: the
-- operator adds one with `npm run admin -- add <email>` or one line in the
-- Supabase SQL editor:
--   insert into public.admins (user_id) select id from auth.users where email = '<email>';
--
-- Aggregates only: counts and per-day totals, never names, emails, ids,
-- registrations, tracks or places.

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.admins enable row level security;
-- No policies: only the operator (direct database / service role) writes it.

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- One call, one JSON object, so the page costs a single request per refresh.
-- Days are Zulu, like the rest of the game.
create function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_now timestamptz := now();
  v_today date := (now() at time zone 'utc')::date;
  v_out jsonb;
begin
  if not public.is_admin() then raise exception 'Only admins can see stats.'; end if;

  with
  -- Someone counts as active when their app refreshed its sign-in (about
  -- hourly while open), they opened My map, or they uploaded a flight.
  seen as (
    select s.user_id as id, coalesce(s.refreshed_at, s.updated_at, s.created_at) as at from auth.sessions s
    union all select p.id, p.map_seen_at from public.profiles p where p.map_seen_at is not null
    union all select f.owner, f.created_at from public.flights f
  ),
  last_seen as (select id, max(at) as at from seen group by id),
  latest_check as (
    select distinct on (c.flight_id) c.flight_id, c.result
    from public.adsb_checks c order by c.flight_id, c.checked_at desc, c.id desc
  ),
  days as (select v_today - 29 + i as day from generate_series(0, 29) i)
  select jsonb_build_object(
    'generated_at', v_now,
    'users', (select jsonb_build_object(
        'total', count(*),
        'last_24h', count(*) filter (where p.created_at > v_now - interval '24 hours'),
        'today', count(*) filter (where (p.created_at at time zone 'utc')::date = v_today),
        'last_7d', count(*) filter (where p.created_at > v_now - interval '7 days'),
        'last_30d', count(*) filter (where p.created_at > v_now - interval '30 days'),
        'onboarded', count(*) filter (where p.onboarded_at is not null),
        'ranked_opt_in', count(*) filter (where p.competitive_opt_in),
        'findable', count(*) filter (where p.discoverable),
        'public_account', count(*) filter (where not p.private_account),
        'with_flight', (select count(distinct f.owner) from public.flights f where f.status in ('scored', 'flagged')))
      from public.profiles p),
    'active', (select jsonb_build_object(
        'last_hour', count(*) filter (where at > v_now - interval '1 hour'),
        'last_24h', count(*) filter (where at > v_now - interval '24 hours'),
        'last_7d', count(*) filter (where at > v_now - interval '7 days'),
        'last_30d', count(*) filter (where at > v_now - interval '30 days'))
      from last_seen),
    'flights', (select jsonb_build_object(
        'total', count(*),
        'last_24h', count(*) filter (where f.created_at > v_now - interval '24 hours'),
        'last_7d', count(*) filter (where f.created_at > v_now - interval '7 days'),
        'scored', count(*) filter (where f.status = 'scored'),
        'held', count(*) filter (where f.status = 'flagged'),
        'rejected', count(*) filter (where f.status = 'rejected'),
        'duplicate', count(*) filter (where f.status = 'duplicate'),
        'in_queue', count(*) filter (where f.status in ('queued', 'processing')),
        'error', count(*) filter (where f.status = 'error'),
        'airborne_hours', round(coalesce(sum(f.airborne_sec) filter (where f.status in ('scored', 'flagged')), 0) / 3600.0, 1),
        'airborne_km', round(coalesce(sum(f.airborne_km) filter (where f.status in ('scored', 'flagged')), 0)::numeric))
      from public.flights f),
    'adsb', (select jsonb_build_object(
        'verified', count(*) filter (where l.result = 'pass'),
        'no_data', count(*) filter (where l.result = 'no_data'),
        'error', count(*) filter (where l.result = 'error'),
        'unchecked', count(*) filter (where l.result is null),
        -- Mismatched flights are deleted; only their rejection notes stay.
        'rejected', (select count(*) from public.adsb_rejections))
      from public.flights f left join latest_check l on l.flight_id = f.id
      where f.status in ('scored', 'flagged')),
    'social', jsonb_build_object(
        'posts', (select count(*) from public.posts where published_at is not null),
        'posts_last_7d', (select count(*) from public.posts where published_at > v_now - interval '7 days'),
        'comments', (select count(*) from public.post_comments),
        'likes', (select count(*) from public.post_likes),
        'follows', (select count(*) from public.follows),
        'messages', (select count(*) from public.messages),
        'messages_last_7d', (select count(*) from public.messages where created_at > v_now - interval '7 days'),
        'clubs', (select count(*) from public.teams)),
    'jobs', (select jsonb_build_object(
        'pending', count(*) filter (where j.status in ('pending', 'running')),
        'failed', count(*) filter (where j.status = 'failed' and j.updated_at > v_now - interval '7 days'))
      from public.jobs j where j.status <> 'done'),
    'daily', (select jsonb_agg(jsonb_build_object('day', d.day, 'signups', coalesce(su.n, 0), 'flights', coalesce(fl.n, 0)) order by d.day)
      from days d
      left join (select (p.created_at at time zone 'utc')::date as day, count(*) as n from public.profiles p
                 where (p.created_at at time zone 'utc')::date >= v_today - 29 group by 1) su on su.day = d.day
      left join (select (f.created_at at time zone 'utc')::date as day, count(*) as n from public.flights f
                 where (f.created_at at time zone 'utc')::date >= v_today - 29 group by 1) fl on fl.day = d.day)
  ) into v_out;
  return v_out;
end $$;

revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.admin_stats() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.admin_stats() to authenticated;
