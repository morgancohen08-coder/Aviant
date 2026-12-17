-- Likes and comments on your posts show in the bell and can be pushed
-- (Morgan, 17 Dec). Pushes stay opt-in per device, with their own switch
-- (profiles.push_post_activity), and never come from a pilot you blocked.
--
-- A like is one row per pilot and post (liking again brings it back to the
-- top; unliking takes it away). A comment is one row per comment, removed
-- with the comment. Nothing about your own likes or comments.

alter table public.notifications
  add column post_id uuid references public.posts (id) on delete cascade,
  add column comment_id bigint references public.post_comments (id) on delete cascade;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('follow_request', 'follow_accepted', 'new_follower', 'message', 'post_like', 'post_comment'));
alter table public.notifications add constraint notifications_post_shape check (
  (kind not in ('post_like', 'post_comment') or post_id is not null)
  and ((kind = 'post_comment') = (comment_id is not null)));

-- One follow notification per actor, as before; likes one per actor and post.
drop index public.notifications_one_per_actor;
create unique index notifications_one_per_actor on public.notifications (pilot, kind, actor)
  where kind in ('follow_request', 'follow_accepted', 'new_follower');
create unique index notifications_one_like on public.notifications (pilot, actor, post_id) where kind = 'post_like';

create or replace function public.notify(p_pilot uuid, p_kind text, p_actor uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (pilot, kind, actor) values (p_pilot, p_kind, p_actor)
  on conflict (pilot, kind, actor) where kind in ('follow_request', 'follow_accepted', 'new_follower')
  do update set created_at = now(), read_at = null;
$$;
revoke execute on function public.notify(uuid, text, uuid) from public, anon, authenticated;

create function public.notify_post_like() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_author uuid;
begin
  if tg_op = 'INSERT' then
    select author into v_author from public.posts where id = new.post_id;
    if v_author is null or v_author = new.pilot or public.blocked_between(v_author, new.pilot) then return null; end if;
    insert into public.notifications (pilot, kind, actor, post_id) values (v_author, 'post_like', new.pilot, new.post_id)
    on conflict (pilot, actor, post_id) where kind = 'post_like' do update set created_at = now(), read_at = null;
  else
    delete from public.notifications where kind = 'post_like' and actor = old.pilot and post_id = old.post_id;
  end if;
  return null;
end $$;
create trigger notify_post_like after insert or delete on public.post_likes
  for each row execute function public.notify_post_like();

create function public.notify_post_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_author uuid;
begin
  select author into v_author from public.posts where id = new.post_id;
  if v_author is null or v_author = new.author or public.blocked_between(v_author, new.author) then return null; end if;
  insert into public.notifications (pilot, kind, actor, post_id, comment_id) values (v_author, 'post_comment', new.author, new.post_id, new.id);
  return null;
end $$;
create trigger notify_post_comment after insert on public.post_comments
  for each row execute function public.notify_post_comment();

-- ---------------------------------------------------------------- the bell
create or replace function public.my_notifications(p_before bigint default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row order by (row->>'sort')::bigint desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', n.id, 'sort', n.id, 'kind', n.kind,
      'seed', md5(a.id::text), 'display_name', public.name_for(auth.uid(), a.id), 'emblem', a.emblem,
      'at', n.created_at, 'read', n.read_at is not null,
      'conversation', n.conversation_id,
      'post', n.post_id,
      'group', (select c.title from public.conversations c where c.id = n.conversation_id and c.kind = 'group'),
      'preview', case when n.kind = 'message' then (
        select public.message_preview(m) from public.messages m where m.conversation_id = n.conversation_id
        order by m.id desc limit 1)
        when n.kind = 'post_comment' then (select left(c.body, 120) from public.post_comments c where c.id = n.comment_id) end,
      'following', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = a.id)
    ) as row
    from public.notifications n
    join public.profiles a on a.id = n.actor and a.suspended_at is null
    where n.pilot = auth.uid() and (p_before is null or n.id < p_before)
      and not (n.kind in ('post_like', 'post_comment') and public.blocked_between(auth.uid(), n.actor))
    order by n.created_at desc, n.id desc
    limit 30
  ) s;
$$;

-- ---------------------------------------------------------------- push
alter table public.profiles add column push_post_activity boolean not null default true;
grant update (push_post_activity) on public.profiles to authenticated;

create or replace function public.queue_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.read_at is not null or new.kind not in ('message', 'follow_request', 'post_like', 'post_comment') then return null; end if;
  if tg_op = 'UPDATE' and new.created_at = old.created_at then return null; end if;
  if not exists (
    select 1 from public.push_devices d join public.profiles p on p.id = d.pilot
    where d.pilot = new.pilot
      and case new.kind when 'message' then p.push_messages when 'follow_request' then p.push_follow_requests else p.push_post_activity end
  ) then return null; end if;
  insert into public.jobs (kind, payload, run_after)
  values ('push', jsonb_build_object('notification_id', new.id::text, 'at', new.created_at),
          now() + make_interval(secs => coalesce((select (value #>> '{}')::int from public.game_settings where key = 'push_delay_seconds'), 15)));
  return null;
end $$;

create or replace function public.push_payload(p_notification bigint, p_at timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare n public.notifications; v_name text; v_group text; v_preview text; v_badge int;
begin
  select * into n from public.notifications where id = p_notification;
  if not found or n.read_at is not null or n.created_at <> p_at then return null; end if;
  if not exists (select 1 from public.profiles where id = n.actor and suspended_at is null) then return null; end if;
  if public.blocked_between(n.pilot, n.actor) then return null; end if;
  if not (select case n.kind when 'message' then push_messages when 'follow_request' then push_follow_requests
                             when 'post_like' then push_post_activity when 'post_comment' then push_post_activity else false end
          from public.profiles where id = n.pilot) then return null; end if;
  v_name := public.name_for(n.pilot, n.actor);
  -- The app icon's badge: everything waiting in the bell, chats included.
  select count(*)::int into v_badge from public.notifications x
    join public.profiles a on a.id = x.actor and a.suspended_at is null
    where x.pilot = n.pilot and x.read_at is null;
  if n.kind = 'message' then
    select c.title into v_group from public.conversations c where c.id = n.conversation_id and c.kind = 'group';
    select public.message_preview(m) into v_preview from public.messages m
      where m.conversation_id = n.conversation_id order by m.id desc limit 1;
    return jsonb_build_object(
      'kind', 'message',
      'title', coalesce(v_group, v_name),
      'body', case when v_group is not null then v_name || ': ' else '' end || coalesce(v_preview, 'New message'),
      'url', '/messages/' || n.conversation_id,
      'tag', 'chat-' || n.conversation_id,
      'badge', v_badge);
  elsif n.kind = 'post_like' then
    return jsonb_build_object(
      'kind', 'post_like', 'title', v_name, 'body', 'liked your post',
      'url', '/post/' || n.post_id, 'tag', 'like-' || n.post_id || '-' || md5(n.actor::text), 'badge', v_badge);
  elsif n.kind = 'post_comment' then
    select left(c.body, 120) into v_preview from public.post_comments c where c.id = n.comment_id;
    if v_preview is null then return null; end if;
    return jsonb_build_object(
      'kind', 'post_comment', 'title', v_name, 'body', 'commented: ' || v_preview,
      'url', '/post/' || n.post_id || '?comment=1', 'tag', 'comment-' || n.comment_id, 'badge', v_badge);
  end if;
  return jsonb_build_object(
    'kind', 'follow_request',
    'title', 'Follow request',
    'body', v_name || ' wants to follow you',
    'url', '/notifications',
    'tag', 'follow-' || md5(n.actor::text),
    'badge', v_badge);
end $$;
revoke execute on function public.push_payload(bigint, timestamptz) from public, anon, authenticated;
