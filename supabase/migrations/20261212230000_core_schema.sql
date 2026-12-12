-- Milestone 2: accounts, flights, personal map, ADS-B verification results, jobs.
-- Hex cells are H3 indexes stored as bigint. Hexing happens in TypeScript
-- (packages/core); Postgres stores and queries the results.

create extension if not exists postgis with schema extensions;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  -- Pseudonym by default (principle 5). Real names are optional.
  display_name text not null default ('Pilot-' || substr(md5(random()::text), 1, 6)),
  home_airport text,
  competitive_opt_in boolean not null default false,
  created_at timestamptz not null default now(),
  constraint display_name_length check (char_length(display_name) between 2 and 40)
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- aircraft
create table public.aircraft (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles (id) on delete cascade,
  registration text not null, -- private by default; never shown to other users
  type text,
  created_at timestamptz not null default now(),
  unique (owner, registration)
);

-- ---------------------------------------------------------------- flights
create table public.flights (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles (id) on delete cascade,
  source text not null default 'upload' check (source in ('upload')),
  file_path text not null,
  -- Aircraft registration the pilot claims; used only for the ADS-B check.
  registration text,
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'scored', 'flagged', 'rejected', 'duplicate', 'error')),
  rejection_code text,
  rejection_message text,
  file_sha256 text,
  fingerprint text,
  duplicate_of uuid references public.flights (id) on delete set null,
  started_at timestamptz,
  ended_at timestamptz,
  airborne_sec integer,
  airborne_km real,
  hex_count integer,
  new_hex_count integer,
  flags text[] not null default '{}',
  config_version text,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index flights_owner_time on public.flights (owner, started_at desc);
create unique index flights_owner_file on public.flights (owner, file_sha256) where file_sha256 is not null and status <> 'duplicate';

-- Simplified airborne path, for the map and the post-flight replay.
create table public.flight_tracks (
  flight_id uuid primary key references public.flights (id) on delete cascade,
  path extensions.geometry (MultiLineString, 4326) not null
);

create table public.flight_cells (
  flight_id uuid not null references public.flights (id) on delete cascade,
  cell bigint not null,
  first_time timestamptz not null,
  primary key (flight_id, cell)
);

-- The permanent personal map: every hex a pilot has ever flown over.
create table public.personal_cells (
  owner uuid not null references public.profiles (id) on delete cascade,
  cell bigint not null,
  first_flight_id uuid references public.flights (id) on delete set null,
  first_time timestamptz not null,
  primary key (owner, cell)
);

-- ---------------------------------------------------------------- ADS-B checks
-- Only the outcome is stored. The ADS-B track itself is fetched, compared in
-- memory and discarded (provider terms limit storage).
create table public.adsb_checks (
  id uuid primary key default gen_random_uuid(),
  flight_id uuid not null references public.flights (id) on delete cascade,
  provider text not null,
  registration text not null,
  result text not null check (result in ('pass', 'fail', 'no_data', 'error')),
  reason text,
  match_share real,
  coverage_share real,
  checked_at timestamptz not null default now()
);
create index adsb_checks_flight on public.adsb_checks (flight_id, checked_at desc);

-- ---------------------------------------------------------------- jobs
-- A small work queue processed by the server worker (FOR UPDATE SKIP LOCKED).
create table public.jobs (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('process_flight', 'verify_adsb', 'delete_file', 'delete_account')),
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  attempts integer not null default 0,
  last_error text,
  run_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_pending on public.jobs (run_after) where status = 'pending';

-- ---------------------------------------------------------------- functions
-- Called by the app after uploading a file to tracks/<user id>/...
create function public.submit_flight(p_file_path text, p_registration text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if split_part(p_file_path, '/', 1) <> auth.uid()::text then
    raise exception 'file must be in your own folder';
  end if;
  insert into public.flights (owner, file_path, registration)
    values (auth.uid(), p_file_path, nullif(upper(trim(p_registration)), ''))
    returning id into v_id;
  insert into public.jobs (kind, payload) values ('process_flight', jsonb_build_object('flight_id', v_id));
  return v_id;
end $$;

-- Rebuild a pilot's personal map from their remaining scored flights.
create function public.rebuild_personal_cells(p_owner uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.personal_cells where owner = p_owner;
  insert into public.personal_cells (owner, cell, first_flight_id, first_time)
  select distinct on (fc.cell) p_owner, fc.cell, fc.flight_id, fc.first_time
  from public.flight_cells fc
  join public.flights f on f.id = fc.flight_id
  where f.owner = p_owner and f.status in ('scored', 'flagged')
  order by fc.cell, fc.first_time;
$$;

-- Deleting a flight removes its cells (cascade), rebuilds the personal map,
-- and queues deletion of the stored file.
create function public.after_flight_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Skip the rebuild when the whole account is going (profile already gone).
  if exists (select 1 from public.profiles where id = old.owner) then
    perform public.rebuild_personal_cells(old.owner);
  end if;
  insert into public.jobs (kind, payload) values ('delete_file', jsonb_build_object('path', old.file_path));
  return old;
end $$;
create trigger flights_after_delete after delete on public.flights
  for each row execute function public.after_flight_delete();

-- Account deletion: the worker removes stored files and the auth user, which
-- cascades to every row the pilot owns.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.jobs (kind, payload) values ('delete_account', jsonb_build_object('user_id', auth.uid()));
end $$;

-- ---------------------------------------------------------------- row-level security
alter table public.profiles enable row level security;
alter table public.aircraft enable row level security;
alter table public.flights enable row level security;
alter table public.flight_tracks enable row level security;
alter table public.flight_cells enable row level security;
alter table public.personal_cells enable row level security;
alter table public.adsb_checks enable row level security;
alter table public.jobs enable row level security; -- no policies: server only

create policy "own profile" on public.profiles for select using (id = auth.uid());
create policy "edit own profile" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy "own aircraft" on public.aircraft for all using (owner = auth.uid()) with check (owner = auth.uid());

create policy "own flights" on public.flights for select using (owner = auth.uid());
create policy "delete own flights" on public.flights for delete using (owner = auth.uid());

create policy "own tracks" on public.flight_tracks for select
  using (exists (select 1 from public.flights f where f.id = flight_id and f.owner = auth.uid()));
create policy "own flight cells" on public.flight_cells for select
  using (exists (select 1 from public.flights f where f.id = flight_id and f.owner = auth.uid()));
create policy "own personal cells" on public.personal_cells for select using (owner = auth.uid());
create policy "own adsb checks" on public.adsb_checks for select
  using (exists (select 1 from public.flights f where f.id = flight_id and f.owner = auth.uid()));

-- Profiles: users may change only these columns.
revoke update on public.profiles from authenticated, anon;
grant update (display_name, home_airport, competitive_opt_in) on public.profiles to authenticated;

revoke execute on function public.rebuild_personal_cells(uuid) from public, anon, authenticated;
revoke execute on function public.submit_flight(text, text) from public, anon;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.submit_flight(text, text) to authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit)
  values ('tracks', 'tracks', false, 20971520)
  on conflict (id) do nothing;

create policy "upload own tracks" on storage.objects for insert to authenticated
  with check (bucket_id = 'tracks' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "read own tracks" on storage.objects for select to authenticated
  using (bucket_id = 'tracks' and (storage.foldername(name))[1] = auth.uid()::text);
