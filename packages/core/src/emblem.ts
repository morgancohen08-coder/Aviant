/**
 * A pilot's emblem: the badge they design for themselves (shape, colour,
 * symbol), shown on boards, the ranked map and share cards. It's purely
 * cosmetic: nothing about it is earned with money or affects standings.
 */
export const EMBLEM_SHAPES = ['hex', 'circle', 'shield', 'diamond'] as const;
export const EMBLEM_COLORS = ['#1C5CFF', '#E8452C', '#00A884', '#FFB400', '#8A3FFC', '#FF3D7F', '#0B7285', '#2B2D42', '#F76707', '#5C940D'] as const;
/**
 * The symbol is an aircraft (Morgan: aircraft only, no stars or mountains). It
 * also chooses the pilot's animated map avatar. 'plane' is the single engine.
 */
export const EMBLEM_GLYPHS = ['plane', 'twin', 'floatplane', 'helicopter', 'ultralight', 'motorglider', 'initials'] as const;
/** The aircraft a pilot without a chosen emblem gets (kept to the first four so existing defaults never change). */
export const DEFAULT_GLYPHS = ['plane', 'twin', 'floatplane', 'helicopter'] as const;
/** Symbols retired in favour of aircraft; stored emblems that used them became 'plane'. */
export const RETIRED_GLYPHS = ['star', 'mountain', 'bolt', 'compass', 'wave', 'sun', 'feather'] as const;

/**
 * Shop extras, bought with coins earned in the game (never with money that
 * affects standings): aircraft symbols drawn with 3D shading, extra badge
 * shapes, finishes and colours. Prices and the daily rotation live in shop.ts
 * and on the server.
 */
export const SHOP_SHAPES = ['roundel', 'wings', 'octagon'] as const;
export const SHOP_COLORS = ['#00B4D8', '#C9A227', '#9AA5B1', '#D6336C', '#0F172A', '#2F9E44'] as const;
export const SHOP_GLYPHS = [
  'jet', 'fighter', 'bizjet', 'cargo', 'airliner', 'trijet', 'quadjet', 'turboprop', 'quadprop',
  'biplane', 'glider', 'bushplane', 'gyroplane', 'balloon',
] as const;
/** How the badge is lit: flat (free) or one of the 3D finishes. */
export const EMBLEM_FINISHES = ['flat', 'glossy', 'chrome', 'gold', 'glass'] as const;

export const ALL_SHAPES = [...EMBLEM_SHAPES, ...SHOP_SHAPES] as const;
export const ALL_COLORS = [...EMBLEM_COLORS, ...SHOP_COLORS] as const;
export const ALL_GLYPHS = [...EMBLEM_GLYPHS, ...SHOP_GLYPHS] as const;

export type EmblemShape = (typeof ALL_SHAPES)[number];
export type EmblemGlyph = (typeof ALL_GLYPHS)[number];
export type EmblemFinish = (typeof EMBLEM_FINISHES)[number];
export interface Emblem { shape: EmblemShape; color: string; glyph: EmblemGlyph; finish?: EmblemFinish }

/** A pilot without a chosen emblem gets a stable one from their id, so boards never look blank. */
export function defaultEmblem(seed: string): Emblem {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  return {
    shape: EMBLEM_SHAPES[h % EMBLEM_SHAPES.length]!,
    color: EMBLEM_COLORS[(h >>> 4) % EMBLEM_COLORS.length]!,
    glyph: DEFAULT_GLYPHS[(h >>> 9) % DEFAULT_GLYPHS.length]!, // never 'initials' by default
  };
}

/** The stored value if it's a valid emblem, else the default for the seed. */
export function emblemOrDefault(value: unknown, seed: string): Emblem {
  let v = value as Partial<Emblem> | null;
  // An emblem saved before the symbols became aircraft keeps its shape and colour.
  if (v && (RETIRED_GLYPHS as readonly string[]).includes(v.glyph as string)) v = { ...v, glyph: 'plane' };
  if (v && (ALL_SHAPES as readonly string[]).includes(v.shape as string)
    && (ALL_COLORS as readonly string[]).includes(v.color as string)
    && (ALL_GLYPHS as readonly string[]).includes(v.glyph as string)
    && (v.finish === undefined || (EMBLEM_FINISHES as readonly string[]).includes(v.finish))) return v as Emblem;
  return defaultEmblem(seed);
}

/** Up to two letters from a display name, for the 'initials' symbol. */
export function initials(name: string): string {
  const words = name.trim().split(/[\s\-_.]+/).filter(Boolean);
  const s = words.length >= 2 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '?').slice(0, 2);
  return s.toUpperCase();
}
