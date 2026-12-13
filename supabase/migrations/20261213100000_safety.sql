-- Safety for the names other pilots see (App Store guideline 1.2): a name filter,
-- reports, per-pilot blocks, and suspensions the operator applies.
-- Pilots are referred to by `seed` (md5 of their id, already on every board), so
-- nobody learns another pilot's account id.

-- 1. Name filter. Terms live in a table so the operator can add more without a release
--    (npm run moderate -- add-term <word>). `whole_word` terms match a whole word only,
--    so "cockpit" or "Scunthorpe"-style names aren't caught; the rest match anywhere.
create table public.blocked_terms (
  term text primary key check (term = lower(term) and char_length(term) between 2 and 40),
  whole_word boolean not null default true
);
alter table public.blocked_terms enable row level security; -- no policies: operator only

insert into public.blocked_terms (term, whole_word) values
  ('fuck', false), ('fucker', true), ('fucking', true), ('shit', true), ('shitty', true), ('bullshit', true),
  ('cunt', true), ('cunts', true), ('bitch', true), ('bastard', true), ('asshole', true), ('arsehole', true),
  ('dickhead', true), ('cock', true), ('pussy', true), ('slut', true), ('whore', true), ('wanker', true),
  ('twat', true), ('porn', true), ('nazi', false), ('hitler', false), ('rape', true), ('rapist', true),
  ('retard', false), ('kys', true), ('admin', true), ('moderator', true), ('aviant', true), ('official', true);

-- Lower case, common digit/symbol swaps undone, everything else turned into spaces.
create function public.normalise_name(p text) returns text
language sql immutable set search_path = '' as $$
  select trim(regexp_replace(translate(lower(coalesce(p, '')), '013457@$!|', 'oieastasii'), '[^a-z]+', ' ', 'g'));
$$;

create function public.name_is_clean(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.blocked_terms b
    where (b.whole_word and (' ' || public.normalise_name(p) || ' ') like ('% ' || b.term || ' %'))
       or (not b.whole_word and replace(public.normalise_name(p), ' ', '') like ('%' || b.term || '%'))
  );
$$;

create function public.check_clean_name() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v text := to_jsonb(new) ->> (case when tg_table_name = 'teams' then 'name' else 'display_name' end);
begin
  if not public.name_is_clean(v) then
    raise exception 'That name isn''t allowed on Aviant. Please pick another.' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger profiles_clean_name before insert or update of display_name on public.profiles
  for each row execute function public.check_clean_name();
create trigger teams_clean_name before insert or update of name on public.teams
  for each row execute function public.check_clean_name();

-- 2. Suspension: a suspended pilot is taken off the competitive map and boards and
--    can't opt back in. Their personal map and flights are untouched.
alter table public.profiles add column suspended_at timestamptz;

create function public.keep_suspended_off_boards() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.suspended_at is not null and new.competitive_opt_in then
    if old.suspended_at is not null then
      raise exception 'Your account can''t join the competitive map right now. Contact support if you think this is a mistake.';
    end if;
    new.competitive_opt_in := false; -- the operator just suspended them
  end if;
  return new;
end $$;
create trigger profiles_suspension before update on public.profiles
  for each row execute function public.keep_suspended_off_boards();

-- 3. Reports.
create table public.reports (
  id bigint generated always as identity primary key,
  reporter uuid references public.profiles (id) on delete set null,
  target_pilot uuid references public.profiles (id) on delete cascade,
  target_team uuid references public.teams (id) on delete cascade,
  reason text not null check (reason in ('name', 'cheating', 'other')),
  note text check (char_length(note) <= 500),
  shown_name text not null, -- what the reporter saw, in case it's changed since
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  outcome text check (char_length(outcome) <= 500),
  constraint one_target check ((target_pilot is null) <> (target_team is null))
);
alter table public.reports enable row level security; -- no policies: read through the operator script

create function public.report_content(p_kind text, p_ref text, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_pilot uuid; v_team uuid; v_name text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if (select count(*) from public.reports where reporter = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You''ve sent a lot of reports today. Thanks: we''ll look at them. Try again tomorrow.';
  end if;
  if p_kind = 'pilot' then
    select id, display_name into v_pilot, v_name from public.profiles where md5(id::text) = p_ref;
  elsif p_kind = 'club' then
    select id, name into v_team, v_name from public.teams where lower(name) = lower(p_ref);
  end if;
  if v_pilot is null and v_team is null then raise exception 'We couldn''t find that pilot or club.'; end if;
  if v_pilot = auth.uid() then raise exception 'You can''t report yourself.'; end if;
  insert into public.reports (reporter, target_pilot, target_team, reason, note, shown_name)
  values (auth.uid(), v_pilot, v_team, p_reason, nullif(trim(p_note), ''), v_name);
end $$;

-- 4. Blocks: a blocked pilot disappears from the blocker's boards and crowns (the app
--    hides rows by seed). Blocks are private: the blocked pilot is never told.
create table public.pilot_blocks (
  blocker uuid not null references public.profiles (id) on delete cascade,
  blocked uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
alter table public.pilot_blocks enable row level security;

create function public.block_pilot(p_seed text, p_block boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id into v from public.profiles where md5(id::text) = p_seed;
  if v is null then raise exception 'We couldn''t find that pilot.'; end if;
  if v = auth.uid() then raise exception 'You can''t block yourself.'; end if;
  if p_block then insert into public.pilot_blocks (blocker, blocked) values (auth.uid(), v) on conflict do nothing;
  else delete from public.pilot_blocks where blocker = auth.uid() and blocked = v; end if;
end $$;

create function public.my_blocks() returns table (seed text, display_name text, emblem jsonb)
language sql stable security definer set search_path = '' as $$
  select md5(p.id::text), p.display_name, p.emblem
  from public.pilot_blocks b join public.profiles p on p.id = b.blocked
  where b.blocker = auth.uid() order by b.created_at desc;
$$;

do $$
declare f text;
begin
  foreach f in array array['report_content(text, text, text, text)', 'block_pilot(text, boolean)', 'my_blocks()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.name_is_clean(text) from public, anon;
grant execute on function public.name_is_clean(text) to authenticated;
