-- Push notifications for new messages and follow requests (Morgan, 15 Dec).
--
-- One table of devices for every kind of push: 'web' (the website installed with
-- Add to Home Screen, Web Push with VAPID) today, 'expo' (the store app, Expo push
-- tokens) later. The trigger, the job and the message text (push_payload) don't
-- know which kind a device is; only the worker's sender for each kind does
-- (packages/server/src/push.ts). Adding native push is a sender plus the app
-- calling register_push_device('expo', …): no schema change.
--
-- Off until the pilot turns it on: a device exists only after they allow
-- notifications on it. Never anything about flights, maps or scores, and never
-- a prompt to do something in the game (principles 1 and 2).

create table public.push_devices (
  id bigint generated always as identity primary key,
  pilot uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('web', 'expo')),
  -- web: the subscription endpoint URL; expo: the ExponentPushToken.
  token text not null check (length(token) between 10 and 1000),
  -- web: { p256dh, auth } from the browser's subscription; expo: {}.
  keys jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  unique (kind, token)
);
create index push_devices_pilot on public.push_devices (pilot);
alter table public.push_devices enable row level security;
-- No policies: pilots reach their devices only through the functions below.

-- What a pilot wants pushed (both on; they matter only once a device is registered).
alter table public.profiles
  add column push_messages boolean not null default true,
  add column push_follow_requests boolean not null default true;
grant update (push_messages, push_follow_requests) on public.profiles to authenticated;

-- Called by the app after the pilot allows notifications, and on each open
-- (subscriptions can change). A device signed in to another account moves over.
create function public.register_push_device(p_kind text, p_token text, p_keys jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_kind not in ('web', 'expo') then raise exception 'unknown device kind'; end if;
  if p_kind = 'web' and (p_token !~ '^https://' or coalesce(p_keys->>'p256dh', '') = '' or coalesce(p_keys->>'auth', '') = '') then
    raise exception 'incomplete web push subscription';
  end if;
  insert into public.push_devices (pilot, kind, token, keys) values (auth.uid(), p_kind, p_token, coalesce(p_keys, '{}'::jsonb))
  on conflict (kind, token) do update set pilot = excluded.pilot, keys = excluded.keys, seen_at = now();
  -- At most 10 devices a pilot: the least recently seen go first.
  delete from public.push_devices where id in (
    select id from public.push_devices where pilot = auth.uid() order by seen_at desc, id desc offset 10);
end $$;

create function public.unregister_push_device(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_devices where pilot = auth.uid() and token = p_token;
$$;

-- The worker's Web Push public key, which browsers need to subscribe. The worker
-- writes it at start-up from its VAPID_PUBLIC_KEY secret; null means push is off.
create function public.push_public_key() returns text
language sql stable security definer set search_path = '' as $$
  select value #>> '{}' from public.game_settings where key = 'web_push_public_key';
$$;

do $$
declare f text;
begin
  foreach f in array array['register_push_device(text, text, jsonb)', 'unregister_push_device(text)', 'push_public_key()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- queueing
alter table public.jobs drop constraint jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check
  check (kind in ('process_flight', 'verify_adsb', 'delete_file', 'delete_account', 'rescore_days', 'crew_changed', 'recompute_season', 'hold_cleared', 'push'));

-- Seconds a push waits before going out. A pilot reading the chat in the app has
-- read it by then, so nothing is pushed; several quick messages send one push.
insert into public.game_settings (key, value) values ('push_delay_seconds', '15') on conflict (key) do nothing;

-- A notification that can be pushed (a message or a follow request) came in or
-- came back unread: queue one push job, if the pilot has a device that wants it.
create function public.queue_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.read_at is not null or new.kind not in ('message', 'follow_request') then return null; end if;
  if tg_op = 'UPDATE' and new.created_at = old.created_at then return null; end if;
  if not exists (
    select 1 from public.push_devices d join public.profiles p on p.id = d.pilot
    where d.pilot = new.pilot
      and case new.kind when 'message' then p.push_messages else p.push_follow_requests end
  ) then return null; end if;
  insert into public.jobs (kind, payload, run_after)
  values ('push', jsonb_build_object('notification_id', new.id::text, 'at', new.created_at),
          now() + make_interval(secs => coalesce((select (value #>> '{}')::int from public.game_settings where key = 'push_delay_seconds'), 15)));
  return null;
end $$;
create trigger queue_push after insert or update of created_at, read_at on public.notifications
  for each row execute function public.queue_push();

-- What to show, the same for every kind of device; null when nothing should go
-- out any more (read, removed, superseded by a newer message, the sender blocked
-- or suspended, or the pilot turned that kind off). The worker calls this when
-- the job runs, so it decides with the latest state.
create function public.push_payload(p_notification bigint, p_at timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare n public.notifications; v_name text; v_group text; v_preview text; v_badge int;
begin
  select * into n from public.notifications where id = p_notification;
  if not found or n.read_at is not null or n.created_at <> p_at then return null; end if;
  if not exists (select 1 from public.profiles where id = n.actor and suspended_at is null) then return null; end if;
  if public.blocked_between(n.pilot, n.actor) then return null; end if;
  if not (select case n.kind when 'message' then push_messages when 'follow_request' then push_follow_requests else false end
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
