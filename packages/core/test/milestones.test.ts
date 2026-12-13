import { describe, expect, it } from 'vitest';
import { explorerLevel, milestones, nextUp, type ProgressStats } from '../src/milestones.ts';

const zero: ProgressStats = { flights: 0, hexes: 0, airports: 0, months_flown: 0, km: 0, takeovers: 0, regions: 0, crew_flights: 0, in_club: false };

describe('milestones', () => {
  it('earns nothing with no flights, and First Flight with one', () => {
    expect(milestones(zero).filter((m) => m.earned)).toEqual([]);
    const one = milestones({ ...zero, flights: 1, hexes: 30, airports: 2 });
    expect(one.filter((m) => m.earned).map((m) => m.title)).toEqual(['Explorer I', 'First Flight']);
    expect(one.find((m) => m.id === 'stamps-3')!.progress).toBeCloseTo(2 / 3);
  });
  it('shows the next step per family, and the last when all are earned', () => {
    const up = nextUp(milestones({ ...zero, hexes: 120, crew_flights: 50 }));
    expect(up.find((m) => m.family === 'Explorer')!.title).toBe('Explorer III');
    expect(up.find((m) => m.family === 'Crew')!.earned).toBe(true);
    expect(new Set(up.map((m) => m.family)).size).toBe(up.length);
  });
  it('never rewards streaks, speed, altitude or long days', () => {
    const text = milestones(zero).map((m) => `${m.title} ${m.goal}`).join(' ').toLowerCase();
    for (const banned of ['streak in a row', 'speed', 'fast', 'altitude', 'high', 'low pass', 'hours', 'in a day', 'consecutive']) {
      expect(text).not.toContain(banned);
    }
  });
  it('levels up by new ground, quickly at first', () => {
    expect(explorerLevel(0)).toMatchObject({ level: 1, next: 10 });
    expect(explorerLevel(10).level).toBe(2);
    expect(explorerLevel(72).level).toBe(3);
    expect(explorerLevel(1000).level).toBe(11);
    expect(explorerLevel(15).progress).toBeCloseTo(5 / 30);
  });
});
