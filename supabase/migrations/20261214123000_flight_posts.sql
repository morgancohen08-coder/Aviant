-- Flight posts: a pilot shares one of their scored flights with up to 4 photos
-- and a caption. Followers see it in their feed with the flight's numbers and,
-- if the pilot chooses, its route. Photos only (no video).
--
-- Who sees a post is decided in one place, `can_view_posts(viewer, author)`:
-- the author, or a follower who can still see the author (discoverable, not
-- suspended, no block either way). Private accounts with follow requests will
-- slot in there (an accepted follow instead of any follow) without touching
-- the feed, the photo policy or the app.
--
-- Photos live in the private bucket `post-photos` at <post id>/<n>.jpg, n from
-- 0 to 3 (never the author's account id, which nobody else may learn). The app shrinks them to JPEG (about 1440 px, a few hundred KB,
-- no EXIF, so no GPS from the camera) before upload; the bucket refuses anything
-- else or over 1 MB. Reading a photo goes through the same visibility check.
-- Deleting a post (by its author, the operator, a deleted flight or account)
-- queues the files for the worker to remove.

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references public.profiles (id) on delete cascade,
  flight_id uuid not null references public.flights (id) on delete cascade,
  caption text not null default '' constraint caption_length check (char_length(caption) <= 500),
  -- Route, hexes and airports on the post. Off: only the numbers and photos.
  show_map boolean not null default true,
  photo_count smallint not null default 0 check (photo_count between 0 and 4),
  -- [{w, h}] per photo, so the feed can lay them out before they load.
  photo_sizes jsonb not null default '[]',
  created_at timestamptz not null default now(),
  -- Null while the photos upload; only published posts are shown.
  published_at timestamptz,
  -- Set when enough pilots report it, or by the operator; hidden until reviewed.
  hidden_at timestamptz,
  unique (author, flight_id)
);
create index posts_author_time on public.posts (author, published_at desc);
create index posts_time on public.posts (published_at desc) where published_at is not null and hidden_at is null;
alter table public.posts enable row level security; -- no policies: everything goes through the functions below

-- Same word filter as names and bios.
create function public.check_clean_caption() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.name_is_clean(new.caption) then
    raise exception 'Something in that caption isn''t allowed on Aviant. Please change it.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger posts_clean_caption before insert or update of caption on public.posts
  for each row execute function public.check_clean_caption();

-- The one visibility rule (see the top of this file).
create function public.can_view_posts(p_viewer uuid, p_author uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_viewer is not null and (p_viewer = p_author or (
    exists (select 1 from public.follows f where f.follower = p_viewer and f.followee = p_author)
    and public.can_see(p_viewer, p_author)));
$$;
revoke execute on function public.can_view_posts(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('post-photos', 'post-photos', false, 1048576, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Upload: only into your own unpublished post, only as 0.jpg .. (photo_count - 1).jpg.
create function public.may_upload_post_photo(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posts p
    where p_name ~ '^[0-9a-f-]{36}/[0-3]\.jpg$'
      and p.author = auth.uid()
      and p.id::text = split_part(p_name, '/', 1)
      and p.published_at is null
      and substr(split_part(p_name, '/', 2), 1, 1)::int < p.photo_count);
$$;

-- Read: whoever may see the post (hidden posts only by their author).
create function public.may_view_post_photo(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posts p
    where p.id::text = split_part(p_name, '/', 1)
      and (p.author = auth.uid() or (p.published_at is not null and p.hidden_at is null and public.can_view_posts(auth.uid(), p.author))));
$$;
revoke execute on function public.may_upload_post_photo(text) from public, anon;
revoke execute on function public.may_view_post_photo(text) from public, anon;
grant execute on function public.may_upload_post_photo(text) to authenticated;
grant execute on function public.may_view_post_photo(text) to authenticated;

create policy "upload own post photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'post-photos' and public.may_upload_post_photo(name));
create policy "read post photos" on storage.objects for select to authenticated
  using (bucket_id = 'post-photos' and public.may_view_post_photo(name));

-- Files go when the post goes (the worker removes them; storage forbids deleting rows directly).
create function public.queue_post_photo_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.jobs (kind, payload)
  select 'delete_file', jsonb_build_object('bucket', 'post-photos', 'path', old.id || '/' || n || '.jpg')
  from generate_series(0, old.photo_count - 1) n;
  return old;
end $$;
create trigger posts_delete_photos after delete on public.posts
  for each row execute function public.queue_post_photo_delete();

-- ---------------------------------------------------------------- writing
-- Step 1: make the post (unpublished) and get its id for the photo paths.
create function public.create_post(p_flight uuid, p_caption text, p_show_map boolean, p_photos int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_photos not between 0 and 4 then raise exception 'A post can have up to 4 photos.'; end if;
  if not exists (select 1 from public.flight_pilots fp join public.flights f on f.id = fp.flight_id
                 where fp.flight_id = p_flight and fp.pilot = auth.uid() and f.status = 'scored') then
    raise exception 'You can post a flight once it''s scored.';
  end if;
  -- An earlier try that never finished uploading.
  delete from public.posts where author = auth.uid() and published_at is null and (flight_id = p_flight or created_at < now() - interval '1 hour');
  if exists (select 1 from public.posts where author = auth.uid() and flight_id = p_flight) then
    raise exception 'You''ve already posted this flight. Edit or delete that post instead.';
  end if;
  if (select count(*) from public.posts where author = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'That''s 20 posts today. Try again tomorrow.';
  end if;
  insert into public.posts (author, flight_id, caption, show_map, photo_count)
  values (auth.uid(), p_flight, trim(coalesce(p_caption, '')), coalesce(p_show_map, true), p_photos)
  returning id into v;
  return v;
end $$;

-- Step 2: after the photos are up, publish. Every photo must be there.
create function public.publish_post(p_post uuid, p_sizes jsonb default '[]') returns void
language plpgsql security definer set search_path = '' as $$
declare p public.posts;
begin
  select * into p from public.posts where id = p_post and author = auth.uid();
  if p.id is null then raise exception 'We couldn''t find that post.'; end if;
  if p.published_at is not null then return; end if;
  if (select count(*) from storage.objects o where o.bucket_id = 'post-photos'
        and o.name in (select p.id || '/' || n || '.jpg' from generate_series(0, p.photo_count - 1) n)) < p.photo_count then
    raise exception 'A photo didn''t finish uploading. Please try again.';
  end if;
  update public.posts set published_at = now(),
    photo_sizes = case when jsonb_typeof(p_sizes) = 'array' and jsonb_array_length(p_sizes) = p.photo_count then p_sizes else '[]' end
  where id = p.id;
end $$;

create function public.edit_post(p_post uuid, p_caption text, p_show_map boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.posts set caption = trim(coalesce(p_caption, '')), show_map = coalesce(p_show_map, show_map)
  where id = p_post and author = auth.uid();
  if not found then raise exception 'We couldn''t find that post.'; end if;
end $$;

create function public.delete_post(p_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.posts where id = p_post and author = auth.uid();
  if not found then raise exception 'We couldn''t find that post.'; end if;
end $$;

-- ---------------------------------------------------------------- reading
-- One reader for the feed, a pilot's posts and a single post:
--   feed(null, null)          posts by you and the pilots you follow, newest first
--   feed(seed, null)          one pilot's posts (their public profile, or your own)
--   feed(null, null, null, post id)  one post
-- Page with p_before (the published_at of the last post shown).
-- Never the registration, the flight's times of day or the home airport. The
-- route, hexes and airports only when the author left "Show map" on.
create function public.feed(p_seed text default null, p_before timestamptz default null, p_limit int default 20, p_post uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row order by (row->>'published_at')::timestamptz desc, row->>'id'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', p.id,
      'seed', md5(a.id::text), 'display_name', a.display_name, 'emblem', a.emblem, 'title_id', a.title_id,
      'is_mine', p.author = auth.uid(),
      'hidden', p.hidden_at is not null,
      'caption', p.caption, 'show_map', p.show_map,
      'photos', (select coalesce(jsonb_agg(jsonb_build_object(
                    'path', p.id || '/' || n || '.jpg',
                    'w', (p.photo_sizes -> n ->> 'w')::int, 'h', (p.photo_sizes -> n ->> 'h')::int) order by n), '[]'::jsonb)
                 from generate_series(0, p.photo_count - 1) n),
      'published_at', p.published_at,
      'flight', jsonb_build_object(
        -- The Zulu day only, never the time.
        'day', to_char(f.started_at at time zone 'UTC', 'YYYY-MM-DD'),
        'airborne_km', f.airborne_km, 'airborne_sec', f.airborne_sec, 'hexes', f.hex_count,
        'airports', case when p.show_map then coalesce((
          select jsonb_agg(v.airport_ident order by v.first_at)
          from (select airport_ident, min(visited_at) as first_at from public.flight_visits where flight_id = f.id group by airport_ident) v), '[]'::jsonb) end),
      'route', case when p.show_map then (select extensions.st_asgeojson(t.path, 5)::jsonb -> 'coordinates' from public.flight_tracks t where t.flight_id = f.id) end,
      'cells', case when p.show_map then (select coalesce(jsonb_agg(c.cell::text), '[]'::jsonb) from public.flight_cells c where c.flight_id = f.id) end
    ) as row
    from public.posts p
    join public.profiles a on a.id = p.author
    join public.flights f on f.id = p.flight_id and f.status = 'scored'
    where auth.uid() is not null
      and p.published_at is not null
      and (p.author = auth.uid() or (p.hidden_at is null and a.suspended_at is null))
      -- Still on the flight (a crew member who left it loses the post from view).
      and exists (select 1 from public.flight_pilots fp where fp.flight_id = p.flight_id and fp.pilot = p.author)
      and public.can_view_posts(auth.uid(), p.author)
      and (p_post is null or p.id = p_post)
      and (p_seed is null or md5(p.author::text) = p_seed)
      and (p_before is null or p.published_at < p_before)
    order by p.published_at desc, p.id
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ) s;
$$;

-- Your own scored flights that don't have a post yet, for "New post".
create function public.postable_flights()
returns table (id uuid, day text, airborne_km real, airborne_sec integer, hexes integer)
language sql stable security definer set search_path = '' as $$
  select f.id, to_char(f.started_at at time zone 'UTC', 'YYYY-MM-DD'), f.airborne_km, f.airborne_sec, f.hex_count
  from public.flight_pilots fp join public.flights f on f.id = fp.flight_id
  where fp.pilot = auth.uid() and f.status = 'scored'
    and not exists (select 1 from public.posts p where p.author = auth.uid() and p.flight_id = f.id and p.published_at is not null)
  order by f.started_at desc
  limit 50;
$$;

-- ---------------------------------------------------------------- reports
-- Reports can name a post. Three pilots reporting the same post hide it until
-- the operator looks (npm run moderate -- remove-post / restore-post).
alter table public.reports add column target_post uuid references public.posts (id) on delete set null;
alter table public.reports drop constraint reports_reason_check;
alter table public.reports add constraint reports_reason_check check (reason in ('name', 'cheating', 'other', 'post'));

create or replace function public.report_content(p_kind text, p_ref text, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_pilot uuid; v_team uuid; v_post uuid; v_name text;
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
  end if;
  if v_pilot is null and v_team is null then raise exception 'We couldn''t find that pilot or club.'; end if;
  if v_pilot = auth.uid() then raise exception 'You can''t report yourself.'; end if;
  insert into public.reports (reporter, target_pilot, target_team, target_post, reason, note, shown_name)
  values (auth.uid(), v_pilot, v_team, v_post, case when p_kind = 'post' then 'post' else p_reason end, nullif(trim(p_note), ''), v_name);
  if v_post is not null and (select count(distinct reporter) from public.reports where target_post = v_post and closed_at is null) >= 3 then
    update public.posts set hidden_at = coalesce(hidden_at, now()) where id = v_post;
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['create_post(uuid, text, boolean, integer)', 'publish_post(uuid, jsonb)', 'edit_post(uuid, text, boolean)',
                           'delete_post(uuid)', 'feed(text, timestamptz, integer, uuid)', 'postable_flights()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
