-- Two pilots can reach a hex in the same second (two aircraft flying together,
-- or the same file uploaded twice by different pilots). The replay in core
-- breaks such ties in a fixed order, and the last one in that order holds the
-- hex. Store that order (seq) so every query agrees with the replay instead of
-- picking whichever row Postgres returns first.
alter table public.ranked_changes add column seq integer not null default 0;
drop index public.ranked_changes_latest;
create index ranked_changes_latest on public.ranked_changes (season, cell, at desc, seq desc);

create or replace view public.season_holders with (security_invoker = false) as
select distinct on (rc.season, rc.cell) rc.season, rc.cell, rc.holder, 0::numeric as total, rc.at as reached_at
from public.ranked_changes rc
order by rc.season, rc.cell, rc.at desc, rc.seq desc;
revoke all on public.season_holders from anon, authenticated;

create or replace function public.area_ranking(p_region text, p_from timestamptz, p_to timestamptz)
returns table (owner uuid, score numeric, reached timestamptz, place bigint)
language sql stable security definer set search_path = '' as $$
  with held as (
    select distinct on (rc.cell) rc.cell, rc.holder, rc.at
    from public.ranked_changes rc
    join public.region_cells reg on reg.cell = rc.cell and reg.region_id = p_region
    where rc.season = to_char((p_to - interval '1 second') at time zone 'UTC', 'YYYY-MM') and rc.at < p_to
    order by rc.cell, rc.at desc, rc.seq desc
  )
  select t.owner, t.score, t.reached, row_number() over (order by t.score desc, t.reached asc, t.owner)
  from (
    select h.holder as owner, count(*)::numeric as score, max(h.at) as reached
    from held h
    join public.profiles p on p.id = h.holder and p.competitive_opt_in
    group by h.holder
  ) t;
$$;

create or replace function public.ranked_holdings(p_season text)
returns table (cell bigint, holder uuid, held_from timestamptz, held_to timestamptz)
language sql stable security definer set search_path = '' as $$
  select rc.cell, rc.holder, rc.at,
         least(coalesce(lead(rc.at) over (partition by rc.cell order by rc.at, rc.seq),
                        ((p_season || '-01')::date + interval '1 month')::timestamp at time zone 'UTC'),
               ((p_season || '-01')::date + interval '1 month')::timestamp at time zone 'UTC',
               now())
  from public.ranked_changes rc
  where rc.season = p_season;
$$;
revoke execute on function public.ranked_holdings(text) from public, anon, authenticated;
