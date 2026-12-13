/**
 * Coins, the daily shop, weekly challenges and the gift box. All cosmetic:
 * coins only buy emblem extras and challenge refreshes, never anything that
 * affects points or standings (principle 4). The server is authoritative
 * (balances, the rotation, unlocks); these lists mirror its tables so the app
 * can draw them, and a test keeps them in step.
 *
 * Safety (principle 1): challenges count things that go up over a week
 * (new hexes, airports, flights, regions). None ask for speed, altitude,
 * hours in a day or a deadline inside the week, and none can be done in the
 * cockpit. The gift box is for opening the app, never for flying.
 */
import { EMBLEM_FINISHES, SHOP_COLORS, SHOP_GLYPHS, SHOP_SHAPES } from './emblem.ts';

export type ShopKind = 'glyph' | 'shape' | 'finish' | 'color';
export interface ShopItem { id: string; kind: ShopKind; value: string; label: string; price: number }

const GLYPH_LABEL: Record<(typeof SHOP_GLYPHS)[number], [string, number]> = {
  jet: ['Delta-wing fighter', 300], fighter: ['Twin-tail fighter', 300], bizjet: ['Business jet', 250], cargo: ['Cargo jet', 300],
  airliner: ['Twin-jet airliner', 300], trijet: ['Tri-jet airliner', 300], quadjet: ['Four-engine jumbo jet', 350],
  turboprop: ['Turboprop', 250], quadprop: ['Four-engine propliner', 300],
  biplane: ['Biplane', 250], glider: ['Glider', 200], bushplane: ['Bush plane', 200], gyroplane: ['Gyroplane', 200], balloon: ['Hot-air balloon', 200],
};
const SHAPE_LABEL: Record<(typeof SHOP_SHAPES)[number], [string, number]> = { roundel: ['Roundel', 180], wings: ['Wings badge', 220], octagon: ['Octagon', 150] };
const FINISH_LABEL: Record<Exclude<(typeof EMBLEM_FINISHES)[number], 'flat'>, [string, number]> = {
  glossy: ['Glossy 3D', 150], chrome: ['Chrome 3D', 250], gold: ['Gold 3D', 350], glass: ['Glass 3D', 250],
};
const COLOR_LABEL: Record<(typeof SHOP_COLORS)[number], string> = {
  '#00B4D8': 'Sky cyan', '#C9A227': 'Brass', '#9AA5B1': 'Aluminium', '#D6336C': 'Raspberry', '#0F172A': 'Midnight', '#2F9E44': 'Runway green',
};

export const SHOP_ITEMS: ShopItem[] = [
  ...SHOP_GLYPHS.map((g) => ({ id: `glyph-${g}`, kind: 'glyph' as const, value: g, label: GLYPH_LABEL[g][0], price: GLYPH_LABEL[g][1] })),
  ...SHOP_SHAPES.map((s) => ({ id: `shape-${s}`, kind: 'shape' as const, value: s, label: SHAPE_LABEL[s][0], price: SHAPE_LABEL[s][1] })),
  ...(Object.keys(FINISH_LABEL) as (keyof typeof FINISH_LABEL)[]).map((f) => ({ id: `finish-${f}`, kind: 'finish' as const, value: f, label: FINISH_LABEL[f][0], price: FINISH_LABEL[f][1] })),
  ...SHOP_COLORS.map((c) => ({ id: `color-${c.slice(1).toLowerCase()}`, kind: 'color' as const, value: c, label: COLOR_LABEL[c], price: 80 })),
];

/** How many of each kind the shop shows each Zulu day. */
export const SHOP_SLOTS: Record<ShopKind, number> = { glyph: 2, shape: 1, finish: 1, color: 2 };

/** Gift box: coins for each day of the 7-day track; one missed day is forgiven. */
export const GIFT_TIERS = [5, 5, 10, 5, 5, 10, 30] as const;
/** The first challenge refresh each week is free; after that each costs this many coins. */
export const REROLL_COST = 40;

/** The shop item that unlocks an emblem value, if it's a shop extra. */
export const shopItemFor = (kind: ShopKind, value: string) => SHOP_ITEMS.find((i) => i.kind === kind && i.value === value) ?? null;
