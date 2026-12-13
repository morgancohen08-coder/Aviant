-- A short bio on the profile: shown on your own Profile, and to others only on
-- a public profile (discoverable). Same word filter as names; reports about it
-- use the 'name' reason ("Report name or bio").
alter table public.profiles add column bio text not null default ''
  constraint bio_length check (char_length(bio) <= 160);
grant update (bio) on public.profiles to authenticated;

create or replace function public.check_clean_bio() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.name_is_clean(new.bio) then
    raise exception 'Something in that bio isn''t allowed on Aviant. Please change it.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger profiles_clean_bio before insert or update of bio on public.profiles
  for each row execute function public.check_clean_bio();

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
    'seed', p_seed, 'display_name', p.display_name, 'emblem', p.emblem, 'title_id', p.title_id, 'frame_id', p.frame_id,
    'bio', p.bio,
    'is_me', p.id = auth.uid(),
    'following', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = p.id),
    'club', (select t.name from public.team_members m join public.teams t on t.id = m.team_id where m.member = p.id and m.left_at is null limit 1),
    'counts', public.public_counts(p.id));
end $$;
