-- Record when each pilot agreed to the terms and privacy policy and confirmed
-- the minimum age, and which version they agreed to. Set only through
-- accept_terms(), so the time is the server's.
alter table public.profiles
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists terms_version text;

create or replace function public.accept_terms(p_version text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_version is null or length(p_version) > 20 then
    raise exception 'bad terms version';
  end if;
  update public.profiles
     set terms_accepted_at = now(), terms_version = p_version
   where id = auth.uid();
end;
$$;

revoke all on function public.accept_terms(text) from public, anon;
grant execute on function public.accept_terms(text) to authenticated;
