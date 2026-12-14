-- Notifications (Morgan): a bell in the app lists follow requests, approved
-- requests, new followers and messages. In the app only: never a push
-- notification (principle 2). Rows are written by triggers, never by pilots.
--
-- Also: follower and following counts and mutual followers on profiles.

create table public.notifications (
  id bigint generated always as identity primary key,
  pilot uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('follow_request', 'follow_accepted', 'new_follower', 'message')),
  actor uuid not null references public.profiles (id) on delete cascade,
  -- Messages: one row per conversation, brought back to the top by each new message.
  conversation_id uuid references public.conversations (id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check ((kind = 'message') = (conversation_id is not null))
);
create unique index notifications_one_per_actor on public.notifications (pilot, kind, actor) where kind <> 'message';
create unique index notifications_one_per_conversation on public.notifications (pilot, conversation_id) where kind = 'message';
create index notifications_recent on public.notifications (pilot, created_at desc);
alter table public.notifications enable row level security;
-- No policies: pilots read them only through my_notifications().

create function public.notify(p_pilot uuid, p_kind text, p_actor uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (pilot, kind, actor) values (p_pilot, p_kind, p_actor)
  on conflict (pilot, kind, actor) where kind <> 'message' do update set created_at = now(), read_at = null;
$$;
revoke execute on function public.notify(uuid, text, uuid) from public, anon, authenticated;

-- Someone asks to follow you; the notification goes when the request is answered or cancelled.
create function public.notify_follow_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify(new.target, 'follow_request', new.requester);
  else
    delete from public.notifications where pilot = old.target and kind = 'follow_request' and actor = old.requester;
  end if;
  return null;
end $$;
create trigger notify_follow_request after insert or delete on public.follow_requests
  for each row execute function public.notify_follow_request();

-- A new follow: a public account hears it has a new follower; on a private
-- account the follower hears they were approved (the owner just approved it).
create function public.notify_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if (select private_account from public.profiles where id = new.followee) then
      perform public.notify(new.follower, 'follow_accepted', new.followee);
    else
      perform public.notify(new.followee, 'new_follower', new.follower);
    end if;
  else
    delete from public.notifications
    where (pilot = old.followee and kind = 'new_follower' and actor = old.follower)
       or (pilot = old.follower and kind = 'follow_accepted' and actor = old.followee);
  end if;
  return null;
end $$;
create trigger notify_follow after insert or delete on public.follows
  for each row execute function public.notify_follow();

-- A message: the other pilot's notification for this conversation comes back unread.
create function public.notify_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_to uuid;
begin
  select case when c.pilot_a = new.sender then c.pilot_b else c.pilot_a end into v_to
  from public.conversations c where c.id = new.conversation_id;
  insert into public.notifications (pilot, kind, actor, conversation_id) values (v_to, 'message', new.sender, new.conversation_id)
  on conflict (pilot, conversation_id) where kind = 'message'
    do update set actor = excluded.actor, created_at = now(), read_at = null;
  return null;
end $$;
create trigger notify_message after insert on public.messages
  for each row execute function public.notify_message();

-- Reading the conversation reads its notification.
create function public.read_message_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.a_read_id > old.a_read_id then
    update public.notifications set read_at = now() where pilot = new.pilot_a and conversation_id = new.id and read_at is null;
  end if;
  if new.b_read_id > old.b_read_id then
    update public.notifications set read_at = now() where pilot = new.pilot_b and conversation_id = new.id and read_at is null;
  end if;
  return null;
end $$;
create trigger read_message_notification after update of a_read_id, b_read_id on public.conversations
  for each row execute function public.read_message_notification();

-- A block clears what each had from the other.
create function public.clear_notifications_on_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notifications
  where (pilot = new.blocker and actor = new.blocked) or (pilot = new.blocked and actor = new.blocker);
  return null;
end $$;
create trigger clear_notifications_on_block after insert on public.pilot_blocks
  for each row execute function public.clear_notifications_on_block();

-- The bell: newest first, 30 at a time. Pilots appear by seed, never by id.
create function public.my_notifications(p_before bigint default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row order by (row->>'sort')::bigint desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', n.id, 'sort', n.id, 'kind', n.kind,
      'seed', md5(a.id::text), 'display_name', a.display_name, 'emblem', a.emblem,
      'at', n.created_at, 'read', n.read_at is not null,
      'preview', case when n.kind = 'message' then (
        select case when m.removed_at is not null then 'Message removed' else left(m.body, 120) end
        from public.messages m where m.conversation_id = n.conversation_id order by m.id desc limit 1) end,
      'following', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = a.id)
    ) as row
    from public.notifications n
    join public.profiles a on a.id = n.actor and a.suspended_at is null
    where n.pilot = auth.uid() and (p_before is null or n.id < p_before)
    order by n.created_at desc, n.id desc
    limit 30
  ) s;
$$;

create function public.unread_notifications() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.notifications n
  join public.profiles a on a.id = n.actor and a.suspended_at is null
  where n.pilot = auth.uid() and n.read_at is null;
$$;

-- Opening the bell reads everything but messages, which are read by opening the conversation.
create function public.read_notifications() returns void
language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now()
  where pilot = auth.uid() and read_at is null and kind <> 'message';
$$;

-- Requests already waiting when this ships show in the bell too.
insert into public.notifications (pilot, kind, actor, created_at)
select target, 'follow_request', requester, created_at from public.follow_requests
on conflict do nothing;

-- ------------------------------------------------------------ counts and mutuals
-- Followers and following as numbers only (never the lists of someone else).
-- Mutuals: pilots I follow who follow them, with up to two names I can see.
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
    'bio', p.bio,
    'is_me', p.id = auth.uid(),
    'private', p.private_account,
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

-- My own numbers, for Profile.
create function public.my_follow_counts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'followers', (select count(*) from public.follows where followee = auth.uid())::int,
    'following', (select count(*) from public.follows where follower = auth.uid())::int,
    'requests', (select count(*) from public.follow_requests where target = auth.uid())::int);
$$;

do $$
declare f text;
begin
  foreach f in array array['my_notifications(bigint)', 'unread_notifications()', 'read_notifications()', 'my_follow_counts()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
