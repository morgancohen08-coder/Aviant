-- Chat upgrade (Morgan): delivered and seen receipts, emoji reactions,
-- stickers and photos in chats, group chats, and private nicknames for
-- friends. Conversations now have members (two for a direct chat, up to 20 in
-- a group), each with how far they've had messages delivered and read.
--
-- Direct chats keep their rule: pilots who follow each other. A group is
-- started by a pilot with friends they can message; anyone in it can add their
-- own friends. Messages from a pilot you've blocked are hidden from you.

-- ---------------------------------------------------------------- conversations
alter table public.conversations
  add column kind text not null default 'direct' check (kind in ('direct', 'group')),
  add column title text check (title is null or char_length(title) between 1 and 40),
  add column created_by uuid references public.profiles (id) on delete set null,
  alter column pilot_a drop not null,
  alter column pilot_b drop not null;
alter table public.conversations drop constraint conversations_check;
alter table public.conversations add constraint conversation_shape check (
  (kind = 'direct' and pilot_a is not null and pilot_b is not null and pilot_a < pilot_b and title is null)
  or (kind = 'group' and pilot_a is null and pilot_b is null and title is not null));

create table public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  pilot uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  -- Messages up to these ids have reached this pilot's app / been read by them.
  delivered_id bigint not null default 0,
  read_id bigint not null default 0,
  left_at timestamptz,
  primary key (conversation_id, pilot)
);
create index conversation_members_pilot on public.conversation_members (pilot) where left_at is null;
alter table public.conversation_members enable row level security; -- no policies: through the functions below

insert into public.conversation_members (conversation_id, pilot, read_id, delivered_id)
select id, pilot_a, a_read_id, a_read_id from public.conversations
union all
select id, pilot_b, b_read_id, b_read_id from public.conversations;

drop trigger read_message_notification on public.conversations;
drop function public.read_message_notification();
alter table public.conversations drop column a_read_id, drop column b_read_id;

-- Group names go through the same word filter as names.
create function public.check_clean_title() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.title is not null and not public.name_is_clean(new.title) then
    raise exception 'Something in that name isn''t allowed on Aviant. Please change it.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger conversations_clean before insert or update of title on public.conversations
  for each row execute function public.check_clean_title();

-- ---------------------------------------------------------------- messages
alter table public.messages
  add column kind text not null default 'text' check (kind in ('text', 'sticker', 'photo')),
  add column sticker text,
  add column photo_path text,
  add column photo_w int,
  add column photo_h int;
alter table public.messages drop constraint message_length;
alter table public.messages add constraint message_shape check (
  char_length(body) <= 1000
  and (kind <> 'text' or char_length(body) >= 1)
  and (kind <> 'sticker' or sticker is not null)
  and (kind <> 'photo' or photo_path is not null or removed_at is not null));

-- Stickers are a fixed, original set drawn by the app (chat.ts STICKERS; a test keeps them in step).
create function public.valid_sticker(p text) returns boolean
language sql immutable as $$
  select p in ('wheels-up', 'blue-skies', 'nice-landing', 'cavok', 'clear-prop', 'hex-hunter',
               'fuel-stop', 'go-around', 'greaser', 'see-you-there', 'roger', 'tailwind');
$$;

create table public.message_reactions (
  message_id bigint not null references public.messages (id) on delete cascade,
  pilot uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (emoji in ('❤️', '👍', '😂', '😮', '🔥', '✈️')),
  created_at timestamptz not null default now(),
  primary key (message_id, pilot)
);
alter table public.message_reactions enable row level security;

-- Who's in a conversation now.
create function public.is_member(p_conv uuid, p_pilot uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members m where m.conversation_id = p_conv and m.pilot = p_pilot and m.left_at is null);
$$;
revoke execute on function public.is_member(uuid, uuid) from public, anon, authenticated;

-- Whether I may write here: a direct chat needs a follow both ways; a group needs me in it.
create function public.can_write(p_conv uuid, p_pilot uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case c.kind
    when 'direct' then public.can_message(c.pilot_a, c.pilot_b) and p_pilot in (c.pilot_a, c.pilot_b)
    else public.is_member(c.id, p_pilot) and not exists (select 1 from public.profiles p where p.id = p_pilot and p.suspended_at is not null)
  end
  from public.conversations c where c.id = p_conv;
$$;
revoke execute on function public.can_write(uuid, uuid) from public, anon, authenticated;

-- Blocked either way.
create function public.blocked_between(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pilot_blocks b where (b.blocker = p_a and b.blocked = p_b) or (b.blocker = p_b and b.blocked = p_a));
$$;
revoke execute on function public.blocked_between(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('message-photos', 'message-photos', false, 1048576, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- <conversation id>/<random uuid>.jpg: upload where you may write, read where you're a member.
create function public.may_upload_message_photo(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
     and coalesce(public.can_write(split_part(p_name, '/', 1)::uuid, auth.uid()), false);
$$;
create function public.may_view_message_photo(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
     and public.is_member(split_part(p_name, '/', 1)::uuid, auth.uid())
     and exists (select 1 from public.messages m where m.photo_path = p_name and m.removed_at is null
                 and not public.blocked_between(auth.uid(), m.sender));
$$;
revoke execute on function public.may_upload_message_photo(text) from public, anon;
revoke execute on function public.may_view_message_photo(text) from public, anon;
grant execute on function public.may_upload_message_photo(text) to authenticated;
grant execute on function public.may_view_message_photo(text) to authenticated;
create policy "upload message photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'message-photos' and public.may_upload_message_photo(name));
create policy "read message photos" on storage.objects for select to authenticated
  using (bucket_id = 'message-photos' and public.may_view_message_photo(name));

-- The file goes when the message goes, or when the operator removes it.
create function public.queue_message_photo_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.photo_path is not null then
      insert into public.jobs (kind, payload) values ('delete_file', jsonb_build_object('bucket', 'message-photos', 'path', old.photo_path));
    end if;
    return old;
  end if;
  if new.removed_at is not null and old.removed_at is null and old.photo_path is not null then
    insert into public.jobs (kind, payload) values ('delete_file', jsonb_build_object('bucket', 'message-photos', 'path', old.photo_path));
    new.photo_path := null;
  end if;
  return new;
end $$;
create trigger messages_delete_photo after delete on public.messages
  for each row execute function public.queue_message_photo_delete();
create trigger messages_remove_photo before update of removed_at on public.messages
  for each row execute function public.queue_message_photo_delete();

-- ---------------------------------------------------------------- nicknames
-- Only you see the nicknames you give (like Instagram and Snapchat).
create table public.pilot_nicknames (
  owner uuid not null references public.profiles (id) on delete cascade,
  target uuid not null references public.profiles (id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 30),
  primary key (owner, target)
);
alter table public.pilot_nicknames enable row level security;
create function public.check_clean_nickname() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.name_is_clean(new.nickname) then
    raise exception 'Something in that nickname isn''t allowed on Aviant. Please change it.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger nicknames_clean before insert or update on public.pilot_nicknames
  for each row execute function public.check_clean_nickname();

-- The name I see for a pilot: my nickname for them, else their display name.
create function public.name_for(p_viewer uuid, p_pilot uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select n.nickname from public.pilot_nicknames n where n.owner = p_viewer and n.target = p_pilot),
                  (select p.display_name from public.profiles p where p.id = p_pilot));
$$;
revoke execute on function public.name_for(uuid, uuid) from public, anon, authenticated;

create function public.set_nickname(p_seed text, p_nickname text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid; v_nick text := nullif(trim(coalesce(p_nickname, '')), '');
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id into v from public.profiles where md5(id::text) = p_seed;
  if v is null or v = auth.uid() then raise exception 'We couldn''t find that pilot.'; end if;
  if v_nick is null then
    delete from public.pilot_nicknames where owner = auth.uid() and target = v;
  else
    if char_length(v_nick) > 30 then raise exception 'Nicknames can be up to 30 characters.'; end if;
    insert into public.pilot_nicknames (owner, target, nickname) values (auth.uid(), v, v_nick)
    on conflict (owner, target) do update set nickname = excluded.nickname;
  end if;
end $$;

-- ---------------------------------------------------------------- opening and writing
-- The direct chat with a pilot (made when it's first needed, if we may write).
create function public.open_direct(p_seed text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid; c uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id into v from public.profiles where md5(id::text) = p_seed;
  if v is null or v = auth.uid() or public.blocked_between(auth.uid(), v) then
    raise exception 'We couldn''t find that conversation.';
  end if;
  select id into c from public.conversations where kind = 'direct' and pilot_a = least(auth.uid(), v) and pilot_b = greatest(auth.uid(), v);
  if c is null then
    if not public.can_message(auth.uid(), v) then raise exception 'You can message pilots who follow you and whom you follow.'; end if;
    insert into public.conversations (kind, pilot_a, pilot_b) values ('direct', least(auth.uid(), v), greatest(auth.uid(), v))
    on conflict (pilot_a, pilot_b) do update set last_message_at = public.conversations.last_message_at
    returning id into c;
    insert into public.conversation_members (conversation_id, pilot) values (c, auth.uid()), (c, v) on conflict do nothing;
  end if;
  return c;
end $$;

-- A group: a name and friends you can message (up to 19 besides you).
create function public.create_group(p_title text, p_seeds text[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c uuid; v_title text := trim(coalesce(p_title, '')); v_ids uuid[];
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if v_title = '' then raise exception 'Give the group a name.'; end if;
  if char_length(v_title) > 40 then raise exception 'Group names can be up to 40 characters.'; end if;
  select array_agg(distinct p.id) into v_ids from public.profiles p where md5(p.id::text) = any (p_seeds) and p.id <> auth.uid();
  if coalesce(array_length(v_ids, 1), 0) < 2 then raise exception 'Pick at least two friends.'; end if;
  if array_length(v_ids, 1) > 19 then raise exception 'A group can have up to 20 pilots.'; end if;
  if exists (select 1 from unnest(v_ids) x where not public.can_message(auth.uid(), x)) then
    raise exception 'You can add pilots who follow you and whom you follow.';
  end if;
  if (select count(*) from public.conversations where created_by = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'That''s a lot of new groups today. Try again tomorrow.';
  end if;
  insert into public.conversations (kind, title, created_by) values ('group', v_title, auth.uid()) returning id into c;
  insert into public.conversation_members (conversation_id, pilot) select c, auth.uid() union select c, x from unnest(v_ids) x;
  return c;
end $$;

-- Add your own friends to a group you're in.
create function public.add_group_members(p_conv uuid, p_seeds text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[];
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from public.conversations where id = p_conv and kind = 'group') or not public.is_member(p_conv, auth.uid()) then
    raise exception 'We couldn''t find that group.';
  end if;
  select array_agg(distinct p.id) into v_ids from public.profiles p where md5(p.id::text) = any (p_seeds) and p.id <> auth.uid();
  if exists (select 1 from unnest(coalesce(v_ids, '{}')) x where not public.can_message(auth.uid(), x)) then
    raise exception 'You can add pilots who follow you and whom you follow.';
  end if;
  if (select count(*) from public.conversation_members where conversation_id = p_conv and left_at is null)
     + (select count(*) from unnest(coalesce(v_ids, '{}')) x where not public.is_member(p_conv, x)) > 20 then
    raise exception 'A group can have up to 20 pilots.';
  end if;
  insert into public.conversation_members (conversation_id, pilot, read_id, delivered_id)
  select p_conv, x, coalesce((select max(id) from public.messages where conversation_id = p_conv), 0), coalesce((select max(id) from public.messages where conversation_id = p_conv), 0)
  from unnest(coalesce(v_ids, '{}')) x
  on conflict (conversation_id, pilot) do update set left_at = null, joined_at = now(),
    read_id = excluded.read_id, delivered_id = excluded.delivered_id;
end $$;

create function public.leave_group(p_conv uuid) returns void
language sql security definer set search_path = '' as $$
  update public.conversation_members m set left_at = now()
  from public.conversations c
  where c.id = m.conversation_id and c.kind = 'group' and m.conversation_id = p_conv and m.pilot = auth.uid() and m.left_at is null;
$$;

create function public.rename_group(p_conv uuid, p_title text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title text := trim(coalesce(p_title, ''));
begin
  if not public.is_member(p_conv, auth.uid()) then raise exception 'We couldn''t find that group.'; end if;
  if v_title = '' or char_length(v_title) > 40 then raise exception 'Group names can be 1 to 40 characters.'; end if;
  update public.conversations set title = v_title where id = p_conv and kind = 'group';
end $$;

drop function public.send_message(text, text);
create function public.send_message(p_conv uuid, p_body text default '', p_kind text default 'text', p_sticker text default null,
                                    p_photo text default null, p_w int default null, p_h int default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m bigint; v_body text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not coalesce(public.can_write(p_conv, auth.uid()), false) then
    if exists (select 1 from public.conversations where id = p_conv and kind = 'group') then
      raise exception 'You''re not in this group any more.';
    end if;
    raise exception 'You can message pilots who follow you and whom you follow.';
  end if;
  if p_kind = 'text' and v_body = '' then raise exception 'Write something first.'; end if;
  if char_length(v_body) > 1000 then raise exception 'Messages can be up to 1,000 characters.'; end if;
  if p_kind = 'sticker' and not public.valid_sticker(p_sticker) then raise exception 'We couldn''t find that sticker.'; end if;
  if p_kind = 'photo' and (p_photo is null or split_part(p_photo, '/', 1) <> p_conv::text
      or not exists (select 1 from storage.objects o where o.bucket_id = 'message-photos' and o.name = p_photo and o.owner_id = auth.uid()::text)) then
    raise exception 'That photo didn''t upload. Try again.';
  end if;
  if p_kind not in ('text', 'sticker', 'photo') then raise exception 'We couldn''t send that.'; end if;
  if (select count(*) from public.messages where sender = auth.uid() and created_at > now() - interval '1 hour') >= 120 then
    raise exception 'That''s a lot of messages this hour. Try again a little later.';
  end if;
  insert into public.messages (conversation_id, sender, body, kind, sticker, photo_path, photo_w, photo_h)
  values (p_conv, auth.uid(), v_body, p_kind,
          case when p_kind = 'sticker' then p_sticker end,
          case when p_kind = 'photo' then p_photo end,
          case when p_kind = 'photo' then p_w end, case when p_kind = 'photo' then p_h end)
  returning id into m;
  update public.conversations set last_message_at = now() where id = p_conv;
  -- Your own message counts as delivered and read.
  update public.conversation_members set read_id = m, delivered_id = m where conversation_id = p_conv and pilot = auth.uid();
  return m;
end $$;

create function public.react_message(p_id bigint, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid; s uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select conversation_id, sender into c, s from public.messages where id = p_id and removed_at is null;
  if c is null or not coalesce(public.can_write(c, auth.uid()), false) or public.blocked_between(auth.uid(), s) then
    raise exception 'We couldn''t find that message.';
  end if;
  if p_emoji is null then
    delete from public.message_reactions where message_id = p_id and pilot = auth.uid();
  else
    insert into public.message_reactions (message_id, pilot, emoji) values (p_id, auth.uid(), p_emoji)
    on conflict (message_id, pilot) do update set emoji = excluded.emoji, created_at = now();
  end if;
end $$;

-- ---------------------------------------------------------------- reading
create function public.message_preview(m public.messages) returns text
language sql immutable as $$
  select case when m.removed_at is not null then 'Message removed'
              when m.kind = 'photo' then 'Photo'
              when m.kind = 'sticker' then 'Sticker'
              else left(m.body, 120) end;
$$;

drop function public.my_conversations();
create function public.my_conversations()
returns table (id uuid, kind text, title text, seed text, display_name text, emblem jsonb, members int,
               last_body text, last_mine boolean, last_sender text, last_at timestamptz, unread bigint, can_message boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind,
         case when c.kind = 'group' then c.title else public.name_for(auth.uid(), o.id) end,
         md5(o.id::text),
         o.display_name, coalesce(o.emblem, null),
         (select count(*)::int from public.conversation_members x where x.conversation_id = c.id and x.left_at is null),
         public.message_preview(lm), lm.sender = auth.uid(),
         case when lm.sender = auth.uid() then 'You' else public.name_for(auth.uid(), lm.sender) end,
         lm.created_at,
         (select count(*) from public.messages x where x.conversation_id = c.id and x.sender <> auth.uid() and x.id > me.read_id
            and not public.blocked_between(auth.uid(), x.sender)),
         coalesce(public.can_write(c.id, auth.uid()), false)
  from public.conversation_members me
  join public.conversations c on c.id = me.conversation_id
  left join public.profiles o on c.kind = 'direct' and o.id = case when c.pilot_a = auth.uid() then c.pilot_b else c.pilot_a end
  cross join lateral (select * from public.messages m where m.conversation_id = c.id
                        and not public.blocked_between(auth.uid(), m.sender) order by m.id desc limit 1) lm
  where me.pilot = auth.uid() and me.left_at is null
    and (c.kind = 'group' or not public.blocked_between(auth.uid(), o.id))
  order by lm.id desc
  limit 100;
$$;

create or replace function public.unread_messages() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(t.unread), 0)::bigint from public.my_conversations() t;
$$;

-- The app has these messages now: "Delivered" for the sender.
create function public.messages_delivered() returns void
language sql security definer set search_path = '' as $$
  update public.conversation_members me set delivered_id = x.top
  from (select conversation_id, max(id) as top from public.messages group by conversation_id) x
  where me.pilot = auth.uid() and me.left_at is null and x.conversation_id = me.conversation_id and x.top > me.delivered_id;
$$;

-- One conversation, newest page first (p_before: the oldest id already shown).
-- Opening it marks it delivered and read.
drop function public.conversation(text, bigint);
create function public.conversation(p_conv uuid, p_before bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.conversations; o uuid; v_max bigint;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into c from public.conversations where id = p_conv;
  if c.id is null or not public.is_member(c.id, auth.uid()) then raise exception 'We couldn''t find that conversation.'; end if;
  if c.kind = 'direct' then
    o := case when c.pilot_a = auth.uid() then c.pilot_b else c.pilot_a end;
    if public.blocked_between(auth.uid(), o) then raise exception 'We couldn''t find that conversation.'; end if;
  end if;
  if p_before is null then
    select max(id) into v_max from public.messages where conversation_id = c.id;
    update public.conversation_members set read_id = greatest(read_id, coalesce(v_max, 0)), delivered_id = greatest(delivered_id, coalesce(v_max, 0))
    where conversation_id = c.id and pilot = auth.uid();
  end if;
  return jsonb_build_object(
    'id', c.id, 'kind', c.kind,
    'title', case when c.kind = 'group' then c.title else public.name_for(auth.uid(), o) end,
    'seed', case when c.kind = 'direct' then md5(o::text) end,
    'can_message', coalesce(public.can_write(c.id, auth.uid()), false),
    'members', (select jsonb_agg(jsonb_build_object(
        'seed', md5(m.pilot::text), 'name', public.name_for(auth.uid(), m.pilot), 'display_name', p.display_name,
        'nickname', (select n.nickname from public.pilot_nicknames n where n.owner = auth.uid() and n.target = m.pilot),
        'emblem', p.emblem, 'is_me', m.pilot = auth.uid(),
        'delivered_id', m.delivered_id, 'read_id', m.read_id, 'can_add', false) order by m.joined_at)
      from public.conversation_members m join public.profiles p on p.id = m.pilot
      where m.conversation_id = c.id and m.left_at is null),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'seed', md5(x.sender::text), 'mine', x.sender = auth.uid(), 'kind', x.kind,
               'body', case when x.removed_at is null and x.kind = 'text' then x.body end,
               'sticker', case when x.removed_at is null then x.sticker end,
               'photo', case when x.removed_at is null and x.photo_path is not null then jsonb_build_object('path', x.photo_path, 'w', x.photo_w, 'h', x.photo_h) end,
               'removed', x.removed_at is not null, 'at', x.created_at,
               'reactions', (select coalesce(jsonb_agg(jsonb_build_object('emoji', r.emoji, 'mine', r.pilot = auth.uid()) order by r.created_at), '[]'::jsonb)
                             from public.message_reactions r where r.message_id = x.id and not public.blocked_between(auth.uid(), r.pilot)))
             order by x.id)
      from (select * from public.messages where conversation_id = c.id and (p_before is null or id < p_before)
              and not public.blocked_between(auth.uid(), sender)
            order by id desc limit 50) x), '[]'::jsonb));
end $$;

-- Friends I could start a chat or group with: pilots who follow me and whom I follow.
create function public.messageable_pilots()
returns table (seed text, display_name text, name text, emblem jsonb)
language sql stable security definer set search_path = '' as $$
  select md5(p.id::text), p.display_name, public.name_for(auth.uid(), p.id), p.emblem
  from public.follows f join public.profiles p on p.id = f.followee
  where f.follower = auth.uid() and public.can_message(auth.uid(), p.id)
  order by lower(public.name_for(auth.uid(), p.id));
$$;

-- ---------------------------------------------------------------- notifications
create or replace function public.notify_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (pilot, kind, actor, conversation_id)
  select m.pilot, 'message', new.sender, new.conversation_id
  from public.conversation_members m
  where m.conversation_id = new.conversation_id and m.pilot <> new.sender and m.left_at is null
    and not public.blocked_between(m.pilot, new.sender)
  on conflict (pilot, conversation_id) where kind = 'message'
    do update set actor = excluded.actor, created_at = now(), read_at = null;
  return null;
end $$;

create function public.read_message_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.read_id > old.read_id then
    update public.notifications set read_at = now()
    where pilot = new.pilot and conversation_id = new.conversation_id and read_at is null;
  end if;
  return null;
end $$;
create trigger read_message_notification after update of read_id on public.conversation_members
  for each row execute function public.read_message_notification();

-- Leaving a group takes its notification away.
create function public.clear_notification_on_leave() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.left_at is not null and old.left_at is null then
    delete from public.notifications where pilot = new.pilot and conversation_id = new.conversation_id;
  end if;
  return null;
end $$;
create trigger clear_notification_on_leave after update of left_at on public.conversation_members
  for each row execute function public.clear_notification_on_leave();

create or replace function public.my_notifications(p_before bigint default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row order by (row->>'sort')::bigint desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', n.id, 'sort', n.id, 'kind', n.kind,
      'seed', md5(a.id::text), 'display_name', public.name_for(auth.uid(), a.id), 'emblem', a.emblem,
      'at', n.created_at, 'read', n.read_at is not null,
      'conversation', n.conversation_id,
      'group', (select c.title from public.conversations c where c.id = n.conversation_id and c.kind = 'group'),
      'preview', case when n.kind = 'message' then (
        select public.message_preview(m) from public.messages m where m.conversation_id = n.conversation_id
        order by m.id desc limit 1) end,
      'following', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = a.id)
    ) as row
    from public.notifications n
    join public.profiles a on a.id = n.actor and a.suspended_at is null
    where n.pilot = auth.uid() and (p_before is null or n.id < p_before)
    order by n.created_at desc, n.id desc
    limit 30
  ) s;
$$;

-- ---------------------------------------------------------------- reports
create or replace function public.report_content(p_kind text, p_ref text, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_pilot uuid; v_team uuid; v_post uuid; v_msg bigint; v_name text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if (select count(*) from public.reports where reporter = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You''ve sent a lot of reports today. Thanks: we''ll look at them. Try again tomorrow.';
  end if;
  if p_kind = 'pilot' then
    select id, display_name into v_pilot, v_name from public.profiles where md5(id::text) = p_ref;
  elsif p_kind = 'club' then
    select id, name into v_team, v_name from public.teams where lower(name) = lower(p_ref);
  elsif p_kind = 'post' then
    select p.id, p.author, a.display_name || ': ' || left(p.caption, 200) into v_post, v_pilot, v_name
    from public.posts p join public.profiles a on a.id = p.author
    where p.id::text = p_ref and p.published_at is not null and public.can_view_posts(auth.uid(), p.author);
    if v_post is null then raise exception 'We couldn''t find that post.'; end if;
  elsif p_kind = 'message' then
    -- Only someone else's message, in a conversation you're in. The report keeps its text (or says it was a photo).
    select m.id, m.sender, a.display_name || ': ' || case when m.kind = 'text' then left(m.body, 400) else '[' || m.kind || coalesce(' ' || m.photo_path, ' ' || m.sticker, '') || ']' end
      into v_msg, v_pilot, v_name
    from public.messages m join public.profiles a on a.id = m.sender
    where p_ref ~ '^[0-9]{1,18}$' and m.id = p_ref::bigint and public.is_member(m.conversation_id, auth.uid()) and m.sender <> auth.uid();
    if v_msg is null then raise exception 'We couldn''t find that message.'; end if;
  end if;
  if v_pilot is null and v_team is null then raise exception 'We couldn''t find that pilot or club.'; end if;
  if v_pilot = auth.uid() then raise exception 'You can''t report yourself.'; end if;
  insert into public.reports (reporter, target_pilot, target_team, target_post, target_message, reason, note, shown_name)
  values (auth.uid(), v_pilot, v_team, v_post, v_msg,
          case when p_kind in ('post', 'message') then p_kind else p_reason end, nullif(trim(p_note), ''), v_name);
  if v_post is not null and (select count(distinct reporter) from public.reports where target_post = v_post and closed_at is null) >= 3 then
    update public.posts set hidden_at = coalesce(hidden_at, now()) where id = v_post;
  end if;
end $$;

-- ---------------------------------------------------------------- profiles
-- The nickname I gave a pilot shows on their profile (only to me).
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

do $$
declare f text;
begin
  foreach f in array array['set_nickname(text, text)', 'open_direct(text)', 'create_group(text, text[])', 'add_group_members(uuid, text[])',
                           'leave_group(uuid)', 'rename_group(uuid, text)', 'send_message(uuid, text, text, text, text, int, int)',
                           'react_message(bigint, text)', 'my_conversations()', 'unread_messages()', 'messages_delivered()',
                           'conversation(uuid, bigint)', 'messageable_pilots()', 'my_notifications(bigint)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
