-- Emblem symbols are aircraft now (Morgan): the old stars, peaks, bolts and so
-- on become the single engine, keeping each pilot's shape and colour. The
-- seaplane and helicopter are free for everyone (coins paid for them come
-- back); the shop gains a business jet, cargo jet and turboprop.
update public.profiles
   set emblem = jsonb_set(emblem, '{glyph}', '"plane"')
 where emblem ->> 'glyph' in ('star', 'mountain', 'bolt', 'compass', 'wave', 'sun', 'feather');

insert into public.coin_ledger (pilot, amount, reason, ref)
select p.pilot, i.price, 'shop', 'refund-' || i.id
from public.pilot_items p join public.shop_items i on i.id = p.item
where i.id in ('glyph-floatplane', 'glyph-helicopter')
on conflict do nothing;
delete from public.pilot_items where item in ('glyph-floatplane', 'glyph-helicopter');
delete from public.shop_items where id in ('glyph-floatplane', 'glyph-helicopter');
insert into public.shop_items (id, kind, value, label, price) values
  ('glyph-bizjet', 'glyph', 'bizjet', 'Business jet', 250),
  ('glyph-cargo', 'glyph', 'cargo', 'Cargo jet', 300),
  ('glyph-turboprop', 'glyph', 'turboprop', 'Turboprop', 250);

create or replace function public.valid_emblem(e jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select e is null or (
    jsonb_typeof(e) = 'object'
    and (select count(*) from jsonb_object_keys(e) k where k not in ('shape', 'color', 'glyph', 'finish')) = 0
    and e->>'shape' in ('hex', 'circle', 'shield', 'diamond', 'roundel', 'wings', 'octagon')
    and e->>'color' in ('#1C5CFF', '#E8452C', '#00A884', '#FFB400', '#8A3FFC', '#FF3D7F', '#0B7285', '#2B2D42', '#F76707', '#5C940D',
                        '#00B4D8', '#C9A227', '#9AA5B1', '#D6336C', '#0F172A', '#2F9E44')
    and e->>'glyph' in ('plane', 'twin', 'floatplane', 'helicopter', 'initials',
                        'jet', 'bizjet', 'cargo', 'airliner', 'turboprop', 'biplane', 'glider', 'bushplane', 'balloon')
    and coalesce(e->>'finish', 'flat') in ('flat', 'glossy', 'chrome', 'gold', 'glass'));
$$;

-- New pilots start with a random free aircraft.
create or replace function public.random_emblem() returns jsonb
language sql volatile set search_path = '' as $$
  select jsonb_build_object(
    'shape', (array['hex', 'circle', 'shield', 'diamond'])[1 + floor(random() * 4)::int],
    'color', (array['#1C5CFF', '#E8452C', '#00A884', '#FFB400', '#8A3FFC', '#FF3D7F', '#0B7285', '#2B2D42', '#F76707', '#5C940D'])[1 + floor(random() * 10)::int],
    'glyph', (array['plane', 'twin', 'floatplane', 'helicopter'])[1 + floor(random() * 4)::int]);
$$;
