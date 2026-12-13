-- First-run welcome: when the pilot accepted the "game only, not navigation
-- or an official logbook" notice. The app shows the welcome until it is set.
alter table public.profiles add column onboarded_at timestamptz;
grant update (onboarded_at) on public.profiles to authenticated;
