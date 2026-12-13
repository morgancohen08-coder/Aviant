-- Held flights ('flagged': the track looks computer-made) used to stay held
-- forever. Two ways out now:
--   1. The worker clears the hold when the flight passes the ADS-B check
--      (config holds.clearOnAdsbPass). ADS-B verifies the pilot's own upload;
--      it never adds territory by itself.
--   2. A reviewer looks at the rest: clear it (it scores) or keep it held
--      (personal map only, as before). Reviewers are added by the operator
--      with `npm run reviewer -- add <email>`; there is no way to become one
--      from the app.

alter table public.flights
  add column hold_cleared_by text check (hold_cleared_by in ('adsb', 'review')),
  add column held_reviewed_at timestamptz,
  add column held_review_note text check (char_length(held_review_note) <= 500);

create table public.reviewers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.reviewers enable row level security;
-- No policies: only the operator (direct database / service role) writes it.

alter table public.jobs drop constraint jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check
  check (kind in ('process_flight', 'verify_adsb', 'delete_file', 'delete_account', 'rescore_days', 'crew_changed', 'recompute_season', 'hold_cleared'));

create function public.is_reviewer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reviewers where user_id = auth.uid());
$$;

-- Held flights waiting for a decision, oldest first. Reviewers see the airborne
-- path (they have to, to judge it), the flags and the pilot's display name;
-- never the registration or email.
create function public.review_queue()
returns table (flight_id uuid, pilot_name text, uploaded_at timestamptz, started_at timestamptz,
               airborne_km real, airborne_sec integer, hex_count integer, flags text[], path jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_reviewer() then raise exception 'Only reviewers can see held flights.'; end if;
  return query
    select f.id, p.display_name, f.created_at, f.started_at, f.airborne_km, f.airborne_sec, f.hex_count, f.flags,
           extensions.st_asgeojson(t.path)::jsonb
    from public.flights f
    join public.profiles p on p.id = f.owner
    left join public.flight_tracks t on t.flight_id = f.id
    where f.status = 'flagged' and f.held_reviewed_at is null
    order by f.created_at;
end $$;

-- p_decision: 'clear' (the flight scores like any other) or 'keep' (stays on
-- the personal map only). Either way it leaves the queue.
create function public.review_held_flight(p_flight uuid, p_decision text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_reviewer() then raise exception 'Only reviewers can decide held flights.'; end if;
  if p_decision not in ('clear', 'keep') then raise exception 'Decision must be clear or keep.'; end if;
  if p_decision = 'clear' then
    update public.flights set status = 'scored', hold_cleared_by = 'review', held_reviewed_at = now(), held_review_note = p_note
    where id = p_flight and status = 'flagged';
    if not found then raise exception 'That flight is not held.'; end if;
    insert into public.jobs (kind, payload) values ('hold_cleared', jsonb_build_object('flight_id', p_flight::text));
  else
    update public.flights set held_reviewed_at = now(), held_review_note = p_note
    where id = p_flight and status = 'flagged';
    if not found then raise exception 'That flight is not held.'; end if;
  end if;
end $$;

revoke execute on function public.is_reviewer() from public, anon;
revoke execute on function public.review_queue() from public, anon;
revoke execute on function public.review_held_flight(uuid, text, text) from public, anon;
grant execute on function public.is_reviewer() to authenticated;
grant execute on function public.review_queue() to authenticated;
grant execute on function public.review_held_flight(uuid, text, text) to authenticated;
