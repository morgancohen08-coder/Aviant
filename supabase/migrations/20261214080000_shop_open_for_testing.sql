-- Testing: coins are switched off and every shop item is free to wear for
-- everyone (Morgan). One setting turns it off again before launch:
--   update public.game_settings set value = 'false' where key = 'shop_open_for_testing';
-- Items worn while it was on stay worn; changing the emblem later checks again.

insert into public.game_settings (key, value) values ('shop_open_for_testing', 'true')
on conflict (key) do nothing;

create function public.shop_open_for_testing() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::boolean from public.game_settings where key = 'shop_open_for_testing'), false);
$$;
revoke execute on function public.shop_open_for_testing() from public, anon;
grant execute on function public.shop_open_for_testing() to authenticated;

create or replace function public.check_emblem_owned() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if new.emblem is null or new.emblem is not distinct from old.emblem then return new; end if;
  if public.shop_open_for_testing() then return new; end if;
  foreach k in array array['glyph', 'shape', 'finish', 'color'] loop
    if exists (select 1 from public.shop_items i where i.kind = k and i.value = new.emblem ->> k)
       and not exists (select 1 from public.pilot_items p join public.shop_items i on i.id = p.item
                       where p.pilot = new.id and i.kind = k and i.value = new.emblem ->> k) then
      raise exception 'Get that % in the shop first.', case k when 'glyph' then 'symbol' else k end;
    end if;
  end loop;
  return new;
end $$;

-- No spending while coins are off.
create or replace function public.buy_item(p_item text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_price int;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if public.shop_open_for_testing() then raise exception 'Coins are off while we test: every item is already free to wear.'; end if;
  perform public.lock_wallet(auth.uid());
  if p_item not in (select public.shop_rotation((now() at time zone 'UTC')::date)) then raise exception 'That isn''t in today''s shop.'; end if;
  if exists (select 1 from public.pilot_items where pilot = auth.uid() and item = p_item) then raise exception 'You already have it.'; end if;
  select price into v_price from public.shop_items where id = p_item;
  if v_price > public.coin_balance(auth.uid()) then raise exception 'Not enough coins yet.'; end if;
  insert into public.pilot_items (pilot, item) values (auth.uid(), p_item);
  insert into public.coin_ledger (pilot, amount, reason, ref) values (auth.uid(), -v_price, 'shop', p_item);
  return public.coin_balance(auth.uid());
end $$;
