-- Turning the testing shop off takes back what pilots never bought.
-- Before this, extras worn while everything was free stayed on until the
-- pilot next changed their emblem, so anyone who put on a gold jumbo during
-- the beta could keep it for good without coins (Dec 18, paywall audit:
-- "cancelled, not checked"). Now, the moment `shop_open_for_testing` goes
-- from true to false (or the row is deleted), every emblem part that is a
-- shop item the pilot doesn't own goes back to the free default for that
-- part: single engine, hex, blue, flat. Items they did buy stay.

create function public.strip_unowned_emblem_extras() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  k text;
  v_default text;
  v_n int;
  v_total int := 0;
begin
  foreach k in array array['glyph', 'shape', 'color', 'finish'] loop
    v_default := case k when 'glyph' then 'plane' when 'shape' then 'hex' when 'color' then '#1C5CFF' else 'flat' end;
    update public.profiles p
       set emblem = jsonb_set(p.emblem, array[k], to_jsonb(v_default))
     where p.emblem ? k
       and exists (select 1 from public.shop_items i where i.kind = k and i.value = p.emblem ->> k)
       and not exists (select 1 from public.pilot_items pi join public.shop_items i on i.id = pi.item
                       where pi.pilot = p.id and i.kind = k and i.value = p.emblem ->> k);
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  return v_total;
end $$;
revoke execute on function public.strip_unowned_emblem_extras() from public, anon, authenticated;

create function public.shop_testing_switched() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_was boolean := coalesce((old.value #>> '{}')::boolean, false);
  v_now boolean := case when tg_op = 'DELETE' then false else coalesce((new.value #>> '{}')::boolean, false) end;
begin
  if old.key = 'shop_open_for_testing' and v_was and not v_now then
    perform public.strip_unowned_emblem_extras();
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function public.shop_testing_switched() from public, anon, authenticated;

create trigger shop_testing_switched after update or delete on public.game_settings
  for each row execute function public.shop_testing_switched();
