import { describe, expect, it } from 'vitest';
import { defaultEmblem, EMBLEM_COLORS, EMBLEM_GLYPHS, emblemOrDefault, initials, SHOP_GLYPHS } from '../src/emblem.ts';

describe('emblems', () => {
  it('gives every pilot a stable default emblem, never initials', () => {
    const a = defaultEmblem('pilot-a');
    expect(defaultEmblem('pilot-a')).toEqual(a);
    for (let i = 0; i < 200; i++) expect(defaultEmblem(`p${i}`).glyph).not.toBe('initials');
    expect(new Set(Array.from({ length: 200 }, (_, i) => defaultEmblem(`p${i}`).color)).size).toBeGreaterThan(5);
  });
  it('accepts a valid stored emblem and falls back on anything else', () => {
    const e = { shape: 'shield', color: EMBLEM_COLORS[2], glyph: 'twin' };
    expect(emblemOrDefault(e, 'x')).toEqual(e);
    // Old non-aircraft symbols become the single engine, keeping shape and colour.
    expect(emblemOrDefault({ ...e, glyph: 'mountain' }, 'x')).toEqual({ ...e, glyph: 'plane' });
    expect(emblemOrDefault({ ...e, color: '#123456' }, 'x')).toEqual(defaultEmblem('x'));
    expect(emblemOrDefault(null, 'x')).toEqual(defaultEmblem('x'));
  });
  it('only offers aircraft (and initials) as symbols', () => {
    expect([...EMBLEM_GLYPHS, ...SHOP_GLYPHS]).not.toContain('mountain');
    expect(EMBLEM_GLYPHS).toEqual(['plane', 'twin', 'floatplane', 'helicopter', 'ultralight', 'motorglider', 'initials']);
    expect(SHOP_GLYPHS).toEqual(expect.arrayContaining(['fighter', 'trijet', 'quadjet', 'quadprop', 'gyroplane']));
    expect(SHOP_GLYPHS).toContain('cargo');
  });
  it('makes initials from display names', () => {
    expect(initials('Morgan Cohen')).toBe('MC');
    expect(initials('Pilot-6b3256')).toBe('P6');
    expect(initials('bee')).toBe('BE');
    expect(initials('')).toBe('?');
  });
});
