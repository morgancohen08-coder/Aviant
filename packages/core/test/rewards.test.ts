import { describe, expect, it } from 'vitest';
import { milestones, type ProgressStats } from '../src/milestones.ts';
import { FRAMES, REWARDS, rewardRule, TITLES, unlockedRewards } from '../src/rewards.ts';

const zero: ProgressStats = { flights: 0, hexes: 0, airports: 0, months_flown: 0, km: 0, takeovers: 0, regions: 0, crew_flights: 0, in_club: false };

describe('milestone rewards', () => {
  it('ties every reward to a real milestone, with unique ids', () => {
    const ids = new Set(milestones(zero).map((m) => m.id));
    for (const r of REWARDS) expect(ids.has(r.milestone), r.id).toBe(true);
    expect(new Set(REWARDS.map((r) => r.id)).size).toBe(REWARDS.length);
    expect(TITLES.map((t) => t.label)).toContain('Captain');
  });
  it('unlocks titles and frames as milestones are earned', () => {
    expect(unlockedRewards(zero).size).toBe(0);
    const u = unlockedRewards({ ...zero, flights: 50, hexes: 260, in_club: true });
    expect([...u].sort()).toEqual(['aviator', 'bronze-wings', 'captain', 'club-colours', 'first-officer', 'navigator', 'silver-wings'].sort());
  });
  it('maps milestones to the stat and threshold the server checks', () => {
    expect(rewardRule('logbook-50')).toEqual({ stat: 'flights', threshold: 50 });
    expect(rewardRule('club-1')).toEqual({ stat: 'in_club', threshold: 1 });
    expect(rewardRule('explorer-1000')).toEqual({ stat: 'hexes', threshold: 1000 });
  });
  it('has nothing for speed, altitude, hours or streaks, and nothing for sale', () => {
    const text = [...TITLES, ...FRAMES].map((r) => r.label).join(' ').toLowerCase();
    for (const bad of ['speed', 'fast', 'altitude', 'high', 'low', 'streak', 'hours', 'barnstorm', 'ace']) expect(text).not.toMatch(new RegExp(`\\b${bad}\\b`));
  });
});
