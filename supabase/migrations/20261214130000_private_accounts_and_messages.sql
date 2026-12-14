-- Private accounts with follow requests, and messages between pilots who
-- follow each other.
--
-- Private accounts (on by default, principle 5): following a private pilot
-- sends a request; nothing changes until they approve it. Posts are for
-- followers only (can_view_posts), so a pending request sees no posts. A
-- public account is followed at once, as before. Pilots who already follow
-- someone keep following them. Turning private off approves every pending
-- request. `discoverable` still decides who can find a profile at all.
--
-- Messages: text only, between two pilots who follow each other (both ways,
-- approved), neither blocked nor suspended. Same word filter as names and
-- captions. Each message can be reported (the report keeps a copy of its text
-- for the operator); blocking ends the follows, so it ends the conversation.
-- Messages are read by polling, never pushed (principle 2: no notifications).

-- ---------------------------------------------------------------- private accounts
alter table public.profiles add column private_account boolean not null default true;
grant update (private_account) on public.profiles to authenticated;

create table public.follow_requests (
  requester uuid not null references public.profiles (id) on delete cascade,
  target uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (requester, target),
  check (requester <> target)
);
create index follow_requests_target on public.follow_requests (target, created_at desc);
alter table public.follow_requests enable row level security; -- no policies: through the functions below

-- The answer is what happened: 'following', 'requested' or 'unfollowed'.
drop function public.follow_pilot(text, boolean);
create function public.follow_pilot(p_seed text, p_follow boolean default true) returns text
language plpgsql security definer set search_path = '' as $$
declare v uuid; v_private boolean;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id, private_account into v, v_private from public.profiles where md5(id::text) = p_seed;
  if v is null then raise exception 'We couldn''t find that pilot.'; end if;
  if v = auth.uid() then raise exception 'You can''t follow yourself.'; end if;
  if not p_follow then
    delete from public.follows where follower = auth.uid() and followee = v;
    delete from public.follow_requests where requester = auth.uid() and target = v;
    return 'unfollowed';
  end if;
  if not public.can_see(auth.uid(), v) then raise exception 'This pilot keeps their profile private.'; end if;
  if exists (select 1 from public.follows where follower = auth.uid() and followee = v) then return 'following'; end if;
  if (select count(*) from public.follows where follower = auth.uid()) >= 500 then raise exception 'You follow 500 pilots already.'; end if;
  if v_private then
    if (select count(*) from public.follow_requests where requester = auth.uid() and created_at > now() - interval '1 day') >= 50 then
      raise exception 'That''s a lot of follow requests today. Try again tomorrow.';
    end if;
    insert into public.follow_requests (requester, target) values (auth.uid(), v) on conflict do nothing;
    return 'requested';
  end if;
  insert into public.follows (follower, followee) values (auth.uid(), v) on conflict do nothing;
  return 'following';
end $$;

-- Requests waiting for me (from pilots I can still see).
create function public.my_follow_requests()
returns table (seed text, display_name text, emblem jsonb, title_id text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select md5(p.id::text), p.display_name, p.emblem, p.title_id, r.created_at
  from public.follow_requests r join public.profiles p on p.id = r.requester
  where r.target = auth.uid() and p.suspended_at is null
    and not exists (select 1 from public.pilot_blocks b where (b.blocker = auth.uid() and b.blocked = p.id) or (b.blocker = p.id and b.blocked = auth.uid()))
  order by r.created_at desc;
$$;

create function public.answer_follow_request(p_seed text, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.follow_requests r where r.target = auth.uid() and md5(r.requester::text) = p_seed returning r.requester into v;
  if v is null then raise exception 'That request is no longer there.'; end if;
  if p_accept then insert into public.follows (follower, followee) values (v, auth.uid()) on conflict do nothing; end if;
end $$;

-- Stop someone following you (they aren't told).
create function public.remove_follower(p_seed text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.follows f where f.followee = auth.uid() and md5(f.follower::text) = p_seed;
end $$;

-- My followers, for a private account to review.
create function public.my_followers()
returns table (seed text, display_name text, emblem jsonb, title_id text, follows_back boolean)
language sql stable security definer set search_path = '' as $$
  select md5(p.id::text), p.display_name, p.emblem, p.title_id,
         exists (select 1 from public.follows b where b.follower = auth.uid() and b.followee = p.id)
  from public.follows f join public.profiles p on p.id = f.follower
  where f.followee = auth.uid()
  order by f.created_at desc;
$$;

-- Going public approves everyone waiting.
create function public.accept_requests_when_public() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.private_account and not new.private_account then
    insert into public.follows (follower, followee)
    select requester, target from public.follow_requests where target = new.id
    on conflict do nothing;
    delete from public.follow_requests where target = new.id;
  end if;
  return new;
end $$;
create trigger profiles_go_public after update of private_account on public.profiles
  for each row execute function public.accept_requests_when_public();

-- A block also drops follow requests both ways.
create or replace function public.unfollow_on_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows where (follower = new.blocked and followee = new.blocker) or (follower = new.blocker and followee = new.blocked);
  delete from public.follow_requests where (requester = new.blocked and target = new.blocker) or (requester = new.blocker and target = new.blocked);
  return new;
end $$;

-- ---------------------------------------------------------------- messages
-- Two pilots may message while they follow each other and nothing stands between them.
create function public.can_message(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_a <> p_b
    and exists (select 1 from public.follows where follower = p_a and followee = p_b)
    and exists (select 1 from public.follows where follower = p_b and followee = p_a)
    and not exists (select 1 from public.pilot_blocks b where (b.blocker = p_a and b.blocked = p_b) or (b.blocker = p_b and b.blocked = p_a))
    and not exists (select 1 from public.profiles p where p.id in (p_a, p_b) and p.suspended_at is not null);
$$;
revoke execute on function public.can_message(uuid, uuid) from public, anon, authenticated;

-- One conversation per pair; pilot_a is the smaller id.
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  pilot_a uuid not null references public.profiles (id) on delete cascade,
  pilot_b uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  a_read_id bigint not null default 0,
  b_read_id bigint not null default 0,
  unique (pilot_a, pilot_b),
  check (pilot_a < pilot_b)
);
create index conversations_b on public.conversations (pilot_b);

create table public.messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender uuid not null references public.profiles (id) on delete cascade,
  body text not null constraint message_length check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  -- Removed by the operator after a report; shown as "Message removed".
  removed_at timestamptz
);
create index messages_conversation on public.messages (conversation_id, id desc);
create index messages_sender_time on public.messages (sender, created_at desc);
alter table public.conversations enable row level security; -- no policies: through the functions below
alter table public.messages enable row level security;

create function public.check_clean_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.name_is_clean(new.body) then
    raise exception 'Something in that message isn''t allowed on Aviant. Please change it.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger messages_clean before insert or update of body on public.messages
  for each row execute function public.check_clean_message();

create function public.send_message(p_seed text, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v uuid; c uuid; m bigint; v_body text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id into v from public.profiles where md5(id::text) = p_seed;
  if v is null then raise exception 'We couldn''t find that pilot.'; end if;
  if not public.can_message(auth.uid(), v) then
    raise exception 'You can message pilots who follow you and whom you follow.';
  end if;
  if v_body = '' then raise exception 'Write something first.'; end if;
  if char_length(v_body) > 1000 then raise exception 'Messages can be up to 1,000 characters.'; end if;
  if (select count(*) from public.messages where sender = auth.uid() and created_at > now() - interval '1 hour') >= 120 then
    raise exception 'That''s a lot of messages this hour. Try again a little later.';
  end if;
  insert into public.conversations (pilot_a, pilot_b) values (least(auth.uid(), v), greatest(auth.uid(), v))
  on conflict (pilot_a, pilot_b) do update set last_message_at = now()
  returning id into c;
  insert into public.messages (conversation_id, sender, body) values (c, auth.uid(), v_body) returning id into m;
  -- Your own message counts as read.
  update public.conversations set
    a_read_id = case when pilot_a = auth.uid() then m else a_read_id end,
    b_read_id = case when pilot_b = auth.uid() then m else b_read_id end
  where id = c;
  return m;
end $$;

-- My conversations, newest first, with the other pilot (by seed), the last
-- message, unread count and whether I can still write.
create function public.my_conversations()
returns table (seed text, display_name text, emblem jsonb, last_body text, last_mine boolean, last_at timestamptz, unread bigint, can_message boolean)
language sql stable security definer set search_path = '' as $$
  select md5(o.id::text), o.display_name, o.emblem,
         case when lm.removed_at is null then lm.body else 'Message removed' end, lm.sender = auth.uid(), lm.created_at,
         (select count(*) from public.messages x where x.conversation_id = c.id and x.sender <> auth.uid()
            and x.id > case when c.pilot_a = auth.uid() then c.a_read_id else c.b_read_id end),
         public.can_message(auth.uid(), o.id)
  from public.conversations c
  join public.profiles o on o.id = case when c.pilot_a = auth.uid() then c.pilot_b else c.pilot_a end
  cross join lateral (select * from public.messages m where m.conversation_id = c.id order by m.id desc limit 1) lm
  where auth.uid() in (c.pilot_a, c.pilot_b)
    and not exists (select 1 from public.pilot_blocks b where (b.blocker = auth.uid() and b.blocked = o.id) or (b.blocker = o.id and b.blocked = auth.uid()))
  order by lm.id desc
  limit 100;
$$;

-- Unread messages in all, for the quiet dot on the Messages button.
create function public.unread_messages() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(t.unread), 0)::bigint from public.my_conversations() t;
$$;

-- One conversation, newest page first (p_before: the oldest id already shown).
-- Reading it marks it read.
create function public.conversation(p_seed text, p_before bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.profiles; c public.conversations; v_max bigint;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into v from public.profiles where md5(id::text) = p_seed;
  if v.id is null or v.id = auth.uid()
     or exists (select 1 from public.pilot_blocks b where (b.blocker = auth.uid() and b.blocked = v.id) or (b.blocker = v.id and b.blocked = auth.uid())) then
    raise exception 'We couldn''t find that conversation.';
  end if;
  select * into c from public.conversations where pilot_a = least(auth.uid(), v.id) and pilot_b = greatest(auth.uid(), v.id);
  if c.id is not null and p_before is null then
    select max(id) into v_max from public.messages where conversation_id = c.id;
    update public.conversations set
      a_read_id = case when pilot_a = auth.uid() then greatest(a_read_id, coalesce(v_max, 0)) else a_read_id end,
      b_read_id = case when pilot_b = auth.uid() then greatest(b_read_id, coalesce(v_max, 0)) else b_read_id end
    where id = c.id;
  end if;
  return jsonb_build_object(
    'seed', p_seed, 'display_name', v.display_name, 'emblem', v.emblem,
    'can_message', public.can_message(auth.uid(), v.id),
    -- The other pilot has read up to here (for "Seen" under my last message).
    'their_read_id', case when c.id is null then 0 when c.pilot_a = auth.uid() then c.b_read_id else c.a_read_id end,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender = auth.uid(),
               'body', case when m.removed_at is null then m.body end, 'removed', m.removed_at is not null, 'at', m.created_at) order by m.id)
      from (select * from public.messages where conversation_id = c.id and (p_before is null or id < p_before) order by id desc limit 50) m), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- reports
alter table public.reports add column target_message bigint references public.messages (id) on delete set null;
alter table public.reports drop constraint reports_reason_check;
alter table public.reports add constraint reports_reason_check check (reason in ('name', 'cheating', 'other', 'post', 'message'));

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
    -- Only a message sent to you, in a conversation you're in. The report keeps its text.
    select m.id, m.sender, a.display_name || ': ' || left(m.body, 400) into v_msg, v_pilot, v_name
    from public.messages m join public.conversations c on c.id = m.conversation_id join public.profiles a on a.id = m.sender
    where p_ref ~ '^[0-9]{1,18}$' and m.id = p_ref::bigint and auth.uid() in (c.pilot_a, c.pilot_b) and m.sender <> auth.uid();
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
-- The public profile says whether the account is private, whether I've asked
-- to follow, whether they follow me, and whether we can message.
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
    'counts', public.public_counts(p.id));
end $$;

do $$
declare f text;
begin
  foreach f in array array['follow_pilot(text, boolean)', 'my_follow_requests()', 'answer_follow_request(text, boolean)', 'remove_follower(text)',
                           'my_followers()', 'send_message(text, text)', 'my_conversations()', 'unread_messages()', 'conversation(text, bigint)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
