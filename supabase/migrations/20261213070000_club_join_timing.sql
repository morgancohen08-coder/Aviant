-- Clubs: when does a new member start counting, and replay the club map when
-- someone joins or leaves.
--
-- Production: from the next Monday 00:00Z (config clubs.joinEffectiveNextWeek),
-- so nobody hops to the winning club mid-week. `npm run try` (testing mode)
-- sets game_settings.club_join_next_week = false: members count from the start,
-- so testers who upload friends' older flights see their club map at once.

create function public.club_effective_from() returns timestamptz
language sql stable set search_path = '' as $$
  select case when coalesce((select (value #>> '{}')::boolean from public.game_settings where key = 'club_join_next_week'), true)
              then public.next_monday_utc()
              else '-infinity'::timestamptz end;
$$;
revoke execute on function public.club_effective_from() from public, anon, authenticated;

-- Joining or leaving a club: replay every month the pilot has points in
-- (the worker skips closed months). Harmless when nothing changed.
create function public.after_team_member_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.jobs (kind, payload)
  select 'recompute_season', jsonb_build_object('season', s.season)
  from (select distinct season from public.daily_points where owner = new.member) s;
  return new;
end $$;
create trigger team_members_change after insert or update of left_at on public.team_members
  for each row execute function public.after_team_member_change();

create or replace function public.create_team(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_team uuid;
  v_code text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.team_members where member = auth.uid() and left_at is null) then
    raise exception 'You''re already in a club. Leave it first to start a new one.';
  end if;
  if exists (select 1 from public.teams where lower(name) = lower(trim(p_name))) then
    raise exception 'There''s already a club with that name.';
  end if;
  loop
    v_code := public.new_crew_code();
    exit when not exists (select 1 from public.teams where code = v_code);
  end loop;
  insert into public.teams (name, code, created_by) values (trim(p_name), v_code, auth.uid()) returning id into v_team;
  insert into public.team_members (team_id, member, effective_from) values (v_team, auth.uid(), public.club_effective_from());
  return v_code;
end $$;

create or replace function public.join_team(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_team public.teams;
  v_max int := coalesce((select (value #>> '{}')::int from public.game_settings where key = 'club_max_members'), 30);
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into v_team from public.teams where code = upper(regexp_replace(p_code, '\s', '', 'g'));
  if v_team.id is null then raise exception 'That club code isn''t valid. Check it with the club.'; end if;
  if exists (select 1 from public.team_members where member = auth.uid() and left_at is null) then
    raise exception 'You''re already in a club. Leave it first to join another.';
  end if;
  if (select count(*) from public.team_members where team_id = v_team.id and left_at is null) >= v_max then
    raise exception 'That club is full (% pilots).', v_max;
  end if;
  insert into public.team_members (team_id, member, effective_from) values (v_team.id, auth.uid(), public.club_effective_from());
  return v_team.name;
end $$;
