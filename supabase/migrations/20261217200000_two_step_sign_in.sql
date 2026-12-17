-- Two-step sign-in (authenticator app, TOTP; free on every Supabase project).
-- Once a pilot has a verified authenticator, a session that has only passed the
-- password (aal1) can do nothing with the data until the code is entered (aal2):
-- every Data API request is refused before it runs, and storage is closed to it.
-- The code itself is checked by Supabase Auth, which these rules don't touch.
-- Pilots without an authenticator, anonymous requests and the worker (service
-- role or a direct connection, no signed-in user) are unaffected.

create or replace function public.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is null
      or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = auth.uid() and f.status = 'verified'
      );
$$;
revoke all on function public.mfa_ok() from public;
grant execute on function public.mfa_ok() to anon, authenticated, service_role;

-- Runs before every Data API (PostgREST) request.
create or replace function public.check_request() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.mfa_ok() then
    raise exception 'Enter the code from your authenticator app first.'
      using errcode = '42501', hint = 'mfa_required';
  end if;
end;
$$;
revoke all on function public.check_request() from public;
grant execute on function public.check_request() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.check_request';
notify pgrst, 'reload config';

-- Storage doesn't go through PostgREST: a restrictive policy is ANDed with
-- every existing permissive one on its files.
drop policy if exists "two-step sign-in" on storage.objects;
create policy "two-step sign-in" on storage.objects as restrictive for all to authenticated
  using (public.mfa_ok()) with check (public.mfa_ok());
