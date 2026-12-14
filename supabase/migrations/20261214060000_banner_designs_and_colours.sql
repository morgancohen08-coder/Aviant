-- More banner designs (frames) and banner colours, unlocked by milestones; three
-- colours are free for everyone (milestone 'free', threshold 0). Cosmetic only,
-- never for sale. Mirrors packages/core/src/rewards.ts (a test keeps them in step).

alter table public.rewards drop constraint rewards_kind_check;
alter table public.rewards add constraint rewards_kind_check check (kind in ('title', 'frame', 'colour'));

insert into public.rewards (id, kind, milestone, stat, threshold) values
  ('runway', 'frame', 'logbook-1', 'flights', 1),
  ('cloud-nine', 'frame', 'logbook-10', 'flights', 10),
  ('contours', 'frame', 'explorer-100', 'hexes', 100),
  ('compass-rose', 'frame', 'regions-1', 'regions', 1),
  ('contrails', 'frame', 'rival-1', 'takeovers', 1),
  ('graticule', 'frame', 'stamps-25', 'airports', 25),
  ('laurels', 'frame', 'regions-3', 'regions', 3),
  ('colour-sky', 'colour', 'free', 'flights', 0),
  ('colour-slate', 'colour', 'free', 'flights', 0),
  ('colour-meadow', 'colour', 'free', 'flights', 0),
  ('colour-sunrise', 'colour', 'logbook-1', 'flights', 1),
  ('colour-lagoon', 'colour', 'stamps-3', 'airports', 3),
  ('colour-lavender', 'colour', 'seasons-3', 'months_flown', 3),
  ('colour-glacier', 'colour', 'explorer-100', 'hexes', 100),
  ('colour-copper', 'colour', 'crew-1', 'crew_flights', 1),
  ('colour-crimson', 'colour', 'rival-1', 'takeovers', 1),
  ('colour-midnight', 'colour', 'logbook-10', 'flights', 10),
  ('colour-aurora', 'colour', 'regions-3', 'regions', 3),
  ('colour-rose-gold', 'colour', 'stamps-25', 'airports', 25),
  ('colour-royal', 'colour', 'explorer-500', 'hexes', 500);

-- What the pilot wears behind their picture. Not writable directly (no column
-- grant): only through equip_banner_colour, which checks it's unlocked.
alter table public.profiles add column colour_id text references public.rewards (id);

create function public.equip_banner_colour(p_colour text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_colour is not null and (not public.reward_unlocked(public.my_progress(), p_colour) or (select kind from public.rewards where id = p_colour) is distinct from 'colour') then
    raise exception 'That colour is still locked.';
  end if;
  update public.profiles set colour_id = p_colour where id = auth.uid();
end $$;
revoke execute on function public.equip_banner_colour(text) from public, anon;
grant execute on function public.equip_banner_colour(text) to authenticated;

-- The public profile shows the banner colour too.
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
    'seed', p_seed, 'display_name', p.display_name, 'emblem', p.emblem, 'title_id', p.title_id, 'frame_id', p.frame_id, 'colour_id', p.colour_id,
    'bio', p.bio,
    'is_me', p.id = auth.uid(),
    'following', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = p.id),
    'club', (select t.name from public.team_members m join public.teams t on t.id = m.team_id where m.member = p.id and m.left_at is null limit 1),
    'counts', public.public_counts(p.id));
end $$;
