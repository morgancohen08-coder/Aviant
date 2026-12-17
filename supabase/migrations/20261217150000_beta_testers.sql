-- Beta (Morgan, 17 Dec): everyone who signs up during the beta is marked as a beta tester and
-- keeps a "Beta tester" tag after the beta data is wiped at launch. Only the server sets it.
alter table public.profiles add column beta_tester boolean not null default false;
update public.profiles set beta_tester = true;

-- At launch, stop marking new pilots:
--   update public.game_settings set value = 'false' where key = 'beta_open';
insert into public.game_settings (key, value) values ('beta_open', 'true') on conflict (key) do nothing;

create function public.mark_beta_tester() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.beta_tester := coalesce((select (value #>> '{}')::boolean from public.game_settings where key = 'beta_open'), false);
  return new;
end $$;
revoke execute on function public.mark_beta_tester() from public, anon, authenticated;
create trigger profiles_beta_tester before insert on public.profiles
  for each row execute function public.mark_beta_tester();

-- The public profile shows the tag.
create or replace function public.pilot_profile(p_seed text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into p from public.profiles where md5(id::text) = p_seed;
  if p.id is null or not public.can_see(auth.uid(), p.id) then
    raise exception 'This pilot keeps their profile private.';
  end if;
  return jsonb_build_object(
    'seed', p_seed, 'display_name', p.display_name, 'emblem', p.emblem, 'title_id', p.title_id, 'frame_id', p.frame_id, 'colour_id', p.colour_id,
    'bio', p.bio, 'beta_tester', p.beta_tester,
    'is_me', p.id = auth.uid(),
    'private', p.private_account,
    'nickname', (select n.nickname from public.pilot_nicknames n where n.owner = auth.uid() and n.target = p.id),
    'following', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = p.id),
    'requested', exists (select 1 from public.follow_requests r where r.requester = auth.uid() and r.target = p.id),
    'follows_you', exists (select 1 from public.follows f where f.follower = p.id and f.followee = auth.uid()),
    'can_message', public.can_message(auth.uid(), p.id),
    'club', (select t.name from public.team_members m join public.teams t on t.id = m.team_id where m.member = p.id and m.left_at is null limit 1),
    'counts', public.public_counts(p.id),
    'followers', (select count(*) from public.follows where followee = p.id)::int,
    'following_count', (select count(*) from public.follows where follower = p.id)::int,
    'mutuals', case when p.id = auth.uid() then 0 else (
      select count(*) from public.follows mine join public.follows theirs on theirs.follower = mine.followee
      where mine.follower = auth.uid() and theirs.followee = p.id and mine.followee <> p.id)::int end,
    'mutual_names', case when p.id = auth.uid() then '[]'::jsonb else coalesce((
      select jsonb_agg(x.display_name) from (
        select m.display_name from public.follows mine
        join public.follows theirs on theirs.follower = mine.followee
        join public.profiles m on m.id = mine.followee
        where mine.follower = auth.uid() and theirs.followee = p.id and mine.followee <> p.id
          and public.can_see(auth.uid(), m.id)
        order by theirs.created_at desc limit 2) x), '[]'::jsonb) end);
end $$;

-- Challenges start fresh after the 17 Dec test-data wipe (Morgan): their progress counted the
-- deleted flights. This week's collected challenges stay done, since their coins were kept;
-- everything else is picked again and the free swap comes back. A copy goes into the wipe's
-- backup schema where it exists (the live database).
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'wipe_backup_20261217') then
    create table wipe_backup_20261217.pilot_challenges as select * from public.pilot_challenges;
    create table wipe_backup_20261217.challenge_rerolls as select * from public.challenge_rerolls;
  end if;
end $$;
delete from public.pilot_challenges where claimed_at is null or week <> public.zulu_week();
delete from public.challenge_rerolls;
