-- More aircraft (Morgan): free ultralight and motor glider; the shop gains a
-- twin-tail fighter, tri-jet and four-engine jumbo airliners, a four-engine
-- propliner and a gyroplane. Labels and prices mirror SHOP_ITEMS in core.
insert into public.shop_items (id, kind, value, label, price) values
  ('glyph-fighter', 'glyph', 'fighter', 'Twin-tail fighter', 300),
  ('glyph-trijet', 'glyph', 'trijet', 'Tri-jet airliner', 300),
  ('glyph-quadjet', 'glyph', 'quadjet', 'Four-engine jumbo jet', 350),
  ('glyph-quadprop', 'glyph', 'quadprop', 'Four-engine propliner', 300),
  ('glyph-gyroplane', 'glyph', 'gyroplane', 'Gyroplane', 200)
on conflict (id) do update set label = excluded.label, price = excluded.price;
update public.shop_items set label = 'Delta-wing fighter' where id = 'glyph-jet';
update public.shop_items set label = 'Twin-jet airliner' where id = 'glyph-airliner';

create or replace function public.valid_emblem(e jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select e is null or (
    jsonb_typeof(e) = 'object'
    and (select count(*) from jsonb_object_keys(e) k where k not in ('shape', 'color', 'glyph', 'finish')) = 0
    and e->>'shape' in ('hex', 'circle', 'shield', 'diamond', 'roundel', 'wings', 'octagon')
    and e->>'color' in ('#1C5CFF', '#E8452C', '#00A884', '#FFB400', '#8A3FFC', '#FF3D7F', '#0B7285', '#2B2D42', '#F76707', '#5C940D',
                        '#00B4D8', '#C9A227', '#9AA5B1', '#D6336C', '#0F172A', '#2F9E44')
    and e->>'glyph' in ('plane', 'twin', 'floatplane', 'helicopter', 'ultralight', 'motorglider', 'initials',
                        'jet', 'fighter', 'bizjet', 'cargo', 'airliner', 'trijet', 'quadjet', 'turboprop', 'quadprop',
                        'biplane', 'glider', 'bushplane', 'gyroplane', 'balloon')
    and coalesce(e->>'finish', 'flat') in ('flat', 'glossy', 'chrome', 'gold', 'glass'));
$$;
