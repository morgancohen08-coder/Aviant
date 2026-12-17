-- Upload limits (cost and abuse). Before this a signed-in account could store
-- any number of 20 MB files in its tracks folder, with or without submitting
-- them, and queue any number of scoring jobs. The limits sit well above what a
-- pilot uses, even someone bringing in a logbook's worth of old tracks:
--   * at most 60 track files an hour and 300 a day,
--   * at most 500 MB of track files a day,
--   * submit_flight follows the same hourly and daily counts.
-- The numbers live in game_settings so they can be changed without a deploy.

insert into public.game_settings (key, value) values
  ('uploads_per_hour', '60'),
  ('uploads_per_day', '300'),
  ('upload_mb_per_day', '500')
on conflict (key) do nothing;

create function public.upload_setting(p_key text, p_default int) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::int from public.game_settings where key = p_key), p_default);
$$;
revoke execute on function public.upload_setting(text, int) from public, anon, authenticated;

-- Storage: may this pilot put one more file in their tracks folder?
create function public.may_upload_track(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  with mine as (
    select o.created_at, coalesce((o.metadata ->> 'size')::bigint, 0) as bytes
    from storage.objects o
    where o.bucket_id = 'tracks'
      and o.name like auth.uid()::text || '/%'
      and o.created_at > now() - interval '1 day'
  )
  select auth.uid() is not null
    and split_part(p_name, '/', 1) = auth.uid()::text
    and (select count(*) from mine where created_at > now() - interval '1 hour') < public.upload_setting('uploads_per_hour', 60)
    and (select count(*) from mine) < public.upload_setting('uploads_per_day', 300)
    and (select coalesce(sum(bytes), 0) from mine) < public.upload_setting('upload_mb_per_day', 500)::bigint * 1048576;
$$;
revoke execute on function public.may_upload_track(text) from public, anon;
grant execute on function public.may_upload_track(text) to authenticated;

drop policy "upload own tracks" on storage.objects;
create policy "upload own tracks" on storage.objects for insert to authenticated
  with check (bucket_id = 'tracks' and (storage.foldername(name))[1] = auth.uid()::text and public.may_upload_track(name));

-- Scoring jobs: the same counts, so a loop can't fill the worker's queue.
create or replace function public.submit_flight(p_file_path text, p_registration text default null, p_class text default 'trainer')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if split_part(p_file_path, '/', 1) <> auth.uid()::text then
    raise exception 'file must be in your own folder';
  end if;
  if (select count(*) from public.flights where owner = auth.uid() and created_at > now() - interval '1 hour')
       >= public.upload_setting('uploads_per_hour', 60)
     or (select count(*) from public.flights where owner = auth.uid() and created_at > now() - interval '1 day')
       >= public.upload_setting('uploads_per_day', 300) then
    raise exception 'That''s a lot of uploads at once. Try the rest a little later.';
  end if;
  insert into public.flights (owner, file_path, registration, claimed_class)
    values (auth.uid(), p_file_path, nullif(upper(trim(p_registration)), ''), coalesce(p_class, 'trainer'))
    returning id into v_id;
  insert into public.jobs (kind, payload) values ('process_flight', jsonb_build_object('flight_id', v_id));
  return v_id;
end $$;

create index if not exists flights_owner_created on public.flights (owner, created_at desc);
