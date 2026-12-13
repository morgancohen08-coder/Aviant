-- Find other pilots, see their public profile and follow them.
-- Private by default (principle 5): a pilot shows up in search and has a
-- public profile only after turning on `discoverable`. A public profile shows
-- the name, emblem, title, frame and lifetime counts; never tracks, flights,
-- times, positions, registrations or the home airport. Pilots are addressed
-- by seed (md5 of the id), never the raw id.

alter table public.profiles add column discoverable boolean not null default false;
grant update (discoverable) on public.profiles to authenticated;

create table public.follows (
  follower uuid not null references public.profiles (id) on delete cascade,
  followee uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
create index follows_followee on public.follows (followee);
alter table public.follows enable row level security;

-- Public counts for one pilot (the same numbers as my_progress, minus anything private).
create function public.public_counts(p_pilot uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select f.* from public.flights f
    join public.flight_pilots fp on fp.flight_id = f.id and fp.pilot = p_pilot
    where f.status = 'scored'
  )
  select jsonb_build_object(
    'flights', (select count(*) from mine),
    'hexes', (select count(*) from public.personal_cells where owner = p_pilot),
    'airports', (select count(*) from public.personal_airports where owner = p_pilot),
    'months_flown', (select count(distinct to_char(started_at at time zone 'UTC', 'YYYY-MM')) from mine),
    'regions', (select count(distinct rc.region_id) from public.region_cells rc
                join public.personal_cells pc on pc.cell = rc.cell and pc.owner = p_pilot),
    'followers', (select count(*) from public.follows where followee = p_pilot));
$$;
revoke execute on function public.public_counts(uuid) from public, anon, authenticated;

-- Who can be seen: discoverable, not suspended, and not blocked either way.
create function public.can_see(p_viewer uuid, p_pilot uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_viewer = p_pilot or exists (
    select 1 from public.profiles p where p.id = p_pilot and p.discoverable and p.suspended_at is null
      and not exists (select 1 from public.pilot_blocks b where (b.blocker = p_viewer and b.blocked = p_pilot) or (b.blocker = p_pilot and b.blocked = p_viewer)));
$$;
revoke execute on function public.can_see(uuid, uuid) from public, anon, authenticated;

create function public.search_pilots(p_query text)
returns table (seed text, display_name text, emblem jsonb, title_id text, hexes bigint, following boolean)
language sql stable security definer set search_path = '' as $$
  select md5(p.id::text), p.display_name, p.emblem, p.title_id,
         (select count(*) from public.personal_cells c where c.owner = p.id),
         exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = p.id)
  from public.profiles p
  where auth.uid() is not null and char_length(trim(p_query)) >= 2 and p.id <> auth.uid()
    and public.can_see(auth.uid(), p.id)
    and p.display_name ilike '%' || replace(replace(replace(trim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by (p.display_name ilike replace(replace(replace(trim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%') desc, p.display_name
  limit 25;
$$;

create function public.pilot_profile(p_seed text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into p from public.profiles where md5(id::text) = p_seed;
  if p.id is null or not public.can_see(auth.uid(), p.id) then
    raise exception 'This pilot keeps their profile private.';
  end if;
  return jsonb_build_object(
    'seed', p_seed, 'display_name', p.display_name, 'emblem', p.emblem, 'title_id', p.title_id, 'frame_id', p.frame_id,
    'is_me', p.id = auth.uid(),
    'following', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = p.id),
    'club', (select t.name from public.team_members m join public.teams t on t.id = m.team_id where m.member = p.id and m.left_at is null limit 1),
    'counts', public.public_counts(p.id));
end $$;

create function public.follow_pilot(p_seed text, p_follow boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id into v from public.profiles where md5(id::text) = p_seed;
  if v is null then raise exception 'We couldn''t find that pilot.'; end if;
  if v = auth.uid() then raise exception 'You can''t follow yourself.'; end if;
  if p_follow then
    if not public.can_see(auth.uid(), v) then raise exception 'This pilot keeps their profile private.'; end if;
    if (select count(*) from public.follows where follower = auth.uid()) >= 500 then raise exception 'You follow 500 pilots already.'; end if;
    insert into public.follows (follower, followee) values (auth.uid(), v) on conflict do nothing;
  else
    delete from public.follows where follower = auth.uid() and followee = v;
  end if;
end $$;

-- People I follow who can still be seen (someone who turns discoverable off drops off the list but stays followed).
create function public.my_following()
returns table (seed text, display_name text, emblem jsonb, title_id text, hexes bigint)
language sql stable security definer set search_path = '' as $$
  select md5(p.id::text), p.display_name, p.emblem, p.title_id, (select count(*) from public.personal_cells c where c.owner = p.id)
  from public.follows f join public.profiles p on p.id = f.followee
  where f.follower = auth.uid() and public.can_see(auth.uid(), p.id)
  order by f.created_at desc;
$$;

-- A blocked pilot can't keep following the blocker.
create function public.unfollow_on_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows where (follower = new.blocked and followee = new.blocker) or (follower = new.blocker and followee = new.blocked);
  return new;
end $$;
create trigger pilot_blocks_unfollow after insert on public.pilot_blocks for each row execute function public.unfollow_on_block();

-- Leaderboards gain a "following" scope: you and the pilots you follow.
create or replace function public.leaderboard(p_board text, p_category text, p_period text, p_scope text default 'all')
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
      where s.value > 0 and (p_scope = 'all'
             or (p_scope = 'home' and p.home_airport = v_home)
             or (p_scope = 'following' and (p.id = auth.uid() or exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = p.id))))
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

do $$
declare f text;
begin
  foreach f in array array['search_pilots(text)', 'pilot_profile(text)', 'follow_pilot(text, boolean)', 'my_following()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
