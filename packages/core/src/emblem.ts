/**
 * A pilot's emblem: the badge they design for themselves (shape, colour,
 * symbol), shown on boards, the ranked map and share cards. It's purely
 * cosmetic: nothing about it is earned with money or affects standings.
 */
export const EMBLEM_SHAPES = ['hex', 'circle', 'shield', 'diamond'] as const;
export const EMBLEM_COLORS = ['#1C5CFF', '#E8452C', '#00A884', '#FFB400', '#8A3FFC', '#FF3D7F', '#0B7285', '#2B2D42', '#F76707', '#5C940D'] as const;
export const EMBLEM_GLYPHS = ['plane', 'star', 'mountain', 'bolt', 'compass', 'wave', 'sun', 'feather', 'initials'] as const;

export type EmblemShape = (typeof EMBLEM_SHAPES)[number];
export type EmblemGlyph = (typeof EMBLEM_GLYPHS)[number];
export interface Emblem { shape: EmblemShape; color: string; glyph: EmblemGlyph }

/** A pilot without a chosen emblem gets a stable one from their id, so boards never look blank. */
export function defaultEmblem(seed: string): Emblem {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  return {
    shape: EMBLEM_SHAPES[h % EMBLEM_SHAPES.length]!,
    color: EMBLEM_COLORS[(h >>> 4) % EMBLEM_COLORS.length]!,
    glyph: EMBLEM_GLYPHS[(h >>> 9) % (EMBLEM_GLYPHS.length - 1)]!, // never 'initials' by default
  };
}

/** The stored value if it's a valid emblem, else the default for the seed. */
export function emblemOrDefault(value: unknown, seed: string): Emblem {
  const v = value as Partial<Emblem> | null;
  if (v && (EMBLEM_SHAPES as readonly string[]).includes(v.shape as string)
    && (EMBLEM_COLORS as readonly string[]).includes(v.color as string)
    && (EMBLEM_GLYPHS as readonly string[]).includes(v.glyph as string)) return v as Emblem;
  return defaultEmblem(seed);
}

/** Up to two letters from a display name, for the 'initials' symbol. */
export function initials(name: string): string {
  const words = name.trim().split(/[\s\-_.]+/).filter(Boolean);
  const s = words.length >= 2 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '?').slice(0, 2);
  return s.toUpperCase();
}
