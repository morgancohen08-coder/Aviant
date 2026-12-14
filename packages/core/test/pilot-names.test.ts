import { describe, expect, it } from 'vitest';
import { NAME_ADJECTIVES, NAME_NOUNS, randomPilotName } from '../src/index.ts';

describe('random pilot names', () => {
  it('reads as adjective + aviation noun + four digits and always fits the name rule', () => {
    for (let i = 0; i < 500; i++) {
      const n = randomPilotName();
      expect(n).toMatch(/^[A-Z][a-z]+[A-Z][a-z]+\d{4}$/);
      expect(n.length).toBeGreaterThanOrEqual(2);
      expect(n.length).toBeLessThanOrEqual(40);
    }
    expect(randomPilotName(() => 0)).toBe(`${NAME_ADJECTIVES[0]}${NAME_NOUNS[0]}0000`);
    expect(randomPilotName(() => 0.99999)).toBe(`${NAME_ADJECTIVES.at(-1)}${NAME_NOUNS.at(-1)}9999`);
  });
  it('has no repeated words', () => {
    expect(new Set(NAME_ADJECTIVES).size).toBe(NAME_ADJECTIVES.length);
    expect(new Set(NAME_NOUNS).size).toBe(NAME_NOUNS.length);
  });
});
