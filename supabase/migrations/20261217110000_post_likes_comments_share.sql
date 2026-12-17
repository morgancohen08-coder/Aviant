-- Posts get likes, a comment section and sharing (Morgan, 17 Dec).
--
-- Who may like, comment or share is the same rule as who may see the post:
-- `post_visible` (published, the viewer passes can_view_posts, and a post
-- hidden after reports only for its author). Comments use the same word
-- filter as messages and captions, can be reported, and are deleted by their
-- writer or by the post's author. Comments from a pilot you blocked, or who
-- blocked you, are left out for you.
--
-- Sharing in Aviant sends a chat message of kind 'post' that points to the
-- post. A recipient sees the post's preview only if they may see the post
-- themselves; otherwise the chat says the post isn't available. Sharing to
-- other apps is a link (https://aviant.fly/post/<id>) that opens the same post
-- under the same rule, so a share never widens who can see a post.

-- ---------------------------------------------------------------- who may see a post
create function public.post_visible(p_post uuid, p_viewer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posts p
    where p.id = p_post and p.published_at is not null
      and public.can_view_posts(p_viewer, p.author)
      and (p.hidden_at is null or p.author = p_viewer));
$$;
revoke execute on function public.post_visible(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- likes
create table public.post_likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  pilot uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, pilot)
);
create index post_likes_pilot on public.post_likes (pilot);
alter table public.post_likes enable row level security; -- no policies: through the functions below

create function public.like_post(p_post uuid, p_like boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.post_visible(p_post, auth.uid()) then raise exception 'This post isn''t available.'; end if;
  if p_like then
    insert into public.post_likes (post_id, pilot) values (p_post, auth.uid()) on conflict do nothing;
  else
    delete from public.post_likes where post_id = p_post and pilot = auth.uid();
  end if;
end $$;

-- ---------------------------------------------------------------- comments
create table public.post_comments (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.posts (id) on delete cascade,
  author uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index post_comments_post on public.post_comments (post_id, id);
create index post_comments_author_time on public.post_comments (author, created_at desc);
alter table public.post_comments enable row level security; -- no policies: through the functions below

create function public.check_clean_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.name_is_clean(new.body) then
    raise exception 'Something in that comment isn''t allowed on Aviant. Please change it.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger post_comments_clean before insert or update of body on public.post_comments
  for each row execute function public.check_clean_comment();

create function public.add_comment(p_post uuid, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_body text := trim(coalesce(p_body, '')); v_id bigint;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.post_visible(p_post, auth.uid()) then raise exception 'This post isn''t available.'; end if;
  if exists (select 1 from public.profiles where id = auth.uid() and suspended_at is not null) then
    raise exception 'Your account can''t comment right now.';
  end if;
  if v_body = '' then raise exception 'Write something first.'; end if;
  if char_length(v_body) > 500 then raise exception 'Comments can be up to 500 characters.'; end if;
  if (select count(*) from public.post_comments where author = auth.uid() and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'That''s a lot of comments this hour. Try again a little later.';
  end if;
  insert into public.post_comments (post_id, author, body) values (p_post, auth.uid(), v_body) returning id into v_id;
  return v_id;
end $$;

create function public.delete_comment(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.post_comments c
  where c.id = p_id
    and (c.author = auth.uid() or exists (select 1 from public.posts p where p.id = c.post_id and p.author = auth.uid()));
  if not found then raise exception 'We couldn''t find that comment.'; end if;
end $$;

create function public.post_comments(p_post uuid)
returns table (id bigint, seed text, name text, emblem jsonb, body text, at timestamptz, mine boolean, can_delete boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_author uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.post_visible(p_post, auth.uid()) then raise exception 'This post isn''t available.'; end if;
  select p.author into v_author from public.posts p where p.id = p_post;
  return query
    select c.id, md5(c.author::text), public.name_for(auth.uid(), c.author), a.emblem, c.body, c.created_at,
           c.author = auth.uid(), c.author = auth.uid() or v_author = auth.uid()
    from public.post_comments c join public.profiles a on a.id = c.author
    where c.post_id = p_post and not public.blocked_between(auth.uid(), c.author)
    order by c.id
    limit 500;
end $$;

-- Likes and comment counts for a page of posts (only posts the pilot may see).
create function public.post_social(p_posts uuid[])
returns table (post_id uuid, likes int, liked boolean, comments int)
language sql stable security definer set search_path = '' as $$
  select x.id,
         (select count(*) from public.post_likes l where l.post_id = x.id)::int,
         exists (select 1 from public.post_likes l where l.post_id = x.id and l.pilot = auth.uid()),
         (select count(*) from public.post_comments c where c.post_id = x.id and not public.blocked_between(auth.uid(), c.author))::int
  from unnest(p_posts[1:100]) as x(id)
  where auth.uid() is not null and public.post_visible(x.id, auth.uid());
$$;

-- ---------------------------------------------------------------- reports
alter table public.reports add column target_comment bigint references public.post_comments (id) on delete set null;
alter table public.reports drop constraint reports_reason_check;
alter table public.reports add constraint reports_reason_check check (reason in ('name', 'cheating', 'other', 'post', 'message', 'comment'));

create or replace function public.report_content(p_kind text, p_ref text, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_pilot uuid; v_team uuid; v_post uuid; v_msg bigint; v_comment bigint; v_name text;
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
    select m.id, m.sender, a.display_name || ': ' || case when m.kind = 'text' then left(m.body, 400) else '[' || m.kind || coalesce(' ' || m.photo_path, ' ' || m.sticker, ' ' || m.post_id::text, '') || ']' end
      into v_msg, v_pilot, v_name
    from public.messages m join public.profiles a on a.id = m.sender
    where p_ref ~ '^[0-9]{1,18}$' and m.id = p_ref::bigint and public.is_member(m.conversation_id, auth.uid()) and m.sender <> auth.uid();
    if v_msg is null then raise exception 'We couldn''t find that message.'; end if;
  elsif p_kind = 'comment' then
    -- Someone else's comment on a post you may see. The report keeps its text.
    select c.id, c.author, a.display_name || ': ' || left(c.body, 400) into v_comment, v_pilot, v_name
    from public.post_comments c join public.profiles a on a.id = c.author
    where p_ref ~ '^[0-9]{1,18}$' and c.id = p_ref::bigint and public.post_visible(c.post_id, auth.uid());
    if v_comment is null then raise exception 'We couldn''t find that comment.'; end if;
  end if;
  if v_pilot is null and v_team is null then raise exception 'We couldn''t find that pilot or club.'; end if;
  if v_pilot = auth.uid() then raise exception 'You can''t report yourself.'; end if;
  insert into public.reports (reporter, target_pilot, target_team, target_post, target_message, target_comment, reason, note, shown_name)
  values (auth.uid(), v_pilot, v_team, v_post, v_msg, v_comment,
          case when p_kind in ('post', 'message', 'comment') then p_kind else p_reason end, nullif(trim(p_note), ''), v_name);
  if v_post is not null and (select count(distinct reporter) from public.reports where target_post = v_post and closed_at is null) >= 3 then
    update public.posts set hidden_at = coalesce(hidden_at, now()) where id = v_post;
  end if;
  -- Three pilots reporting one comment take it down until the operator looks (the report keeps its text).
  if v_comment is not null and (select count(distinct reporter) from public.reports where target_comment = v_comment and closed_at is null) >= 3 then
    delete from public.post_comments where id = v_comment;
  end if;
end $$;

-- ---------------------------------------------------------------- sharing a post in a chat
alter table public.messages add column post_id uuid references public.posts (id) on delete set null;
alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('text', 'sticker', 'photo', 'post'));

create function public.share_post(p_conv uuid, p_post uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m bigint;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not coalesce(public.can_write(p_conv, auth.uid()), false) then
    if exists (select 1 from public.conversations where id = p_conv and kind = 'group') then
      raise exception 'You''re not in this group any more.';
    end if;
    raise exception 'You can message pilots who follow you and whom you follow.';
  end if;
  if not public.post_visible(p_post, auth.uid()) then raise exception 'This post isn''t available.'; end if;
  if (select count(*) from public.messages where sender = auth.uid() and created_at > now() - interval '1 hour') >= 120 then
    raise exception 'That''s a lot of messages this hour. Try again a little later.';
  end if;
  insert into public.messages (conversation_id, sender, body, kind, post_id) values (p_conv, auth.uid(), '', 'post', p_post)
  returning id into m;
  update public.conversations set last_message_at = now() where id = p_conv;
  update public.conversation_members set read_id = m, delivered_id = m where conversation_id = p_conv and pilot = auth.uid();
  return m;
end $$;

create or replace function public.message_preview(m public.messages) returns text
language sql immutable as $$
  select case when m.removed_at is not null then 'Message removed'
              when m.kind = 'photo' then 'Photo'
              when m.kind = 'sticker' then 'Sticker'
              when m.kind = 'post' then 'Shared a post'
              else left(m.body, 120) end;
$$;

-- A shared post as the viewer may see it, or null (deleted, hidden, or not theirs to see).
create function public.shared_post_card(p_post uuid, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'seed', md5(p.author::text), 'name', public.name_for(p_viewer, p.author), 'emblem', a.emblem,
    'caption', left(p.caption, 140),
    'photo', case when p.photo_count > 0 then jsonb_build_object('path', p.id::text || '/0.jpg', 'w', p.photo_sizes -> 0 -> 'w', 'h', p.photo_sizes -> 0 -> 'h') end,
    'km', f.airborne_km, 'hexes', f.hex_count)
  from public.posts p
  join public.profiles a on a.id = p.author
  left join public.flights f on f.id = p.flight_id
  where p.id = p_post and public.post_visible(p.id, p_viewer);
$$;
revoke execute on function public.shared_post_card(uuid, uuid) from public, anon, authenticated;

create or replace function public.conversation(p_conv uuid, p_before bigint default null)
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
               'post', case when x.removed_at is null and x.kind = 'post' and x.post_id is not null then public.shared_post_card(x.post_id, auth.uid()) end,
               'removed', x.removed_at is not null, 'at', x.created_at,
               'reactions', (select coalesce(jsonb_agg(jsonb_build_object('emoji', r.emoji, 'mine', r.pilot = auth.uid()) order by r.created_at), '[]'::jsonb)
                             from public.message_reactions r where r.message_id = x.id and not public.blocked_between(auth.uid(), r.pilot)))
             order by x.id)
      from (select * from public.messages where conversation_id = c.id and (p_before is null or id < p_before)
              and not public.blocked_between(auth.uid(), sender)
            order by id desc limit 50) x), '[]'::jsonb));
end $$;

do $$
declare f text;
begin
  foreach f in array array['like_post(uuid, boolean)', 'add_comment(uuid, text)', 'delete_comment(bigint)', 'post_comments(uuid)',
                           'post_social(uuid[])', 'share_post(uuid, uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
