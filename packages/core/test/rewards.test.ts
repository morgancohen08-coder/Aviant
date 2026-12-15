import { describe, expect, it } from 'vitest';
import { explorerLevel, levelHexes, milestones, type ProgressStats } from '../src/milestones.ts';
import { COLOURS, FRAMES, nextTitle, REWARDS, rewardRule, TITLES, unlockedRewards } from '../src/rewards.ts';

const zero: ProgressStats = { flights: 0, hexes: 0, airports: 0, months_flown: 0, km: 0, takeovers: 0, regions: 0, crew_flights: 0, in_club: false };

describe('milestone rewards', () => {
  it('ties every reward to a real milestone, with unique ids', () => {
    const ids = new Set(milestones(zero).map((m) => m.id));
    for (const r of REWARDS) expect(r.milestone === 'free' || /^level-\d+$/.test(r.milestone) || ids.has(r.milestone), r.id).toBe(true);
    expect(new Set(REWARDS.map((r) => r.id)).size).toBe(REWARDS.length);
    expect(TITLES.map((t) => t.label)).toContain('Captain');
  });
  it('unlocks titles and frames as milestones are earned', () => {
    const free = ['colour-sky', 'colour-slate', 'colour-meadow'];
    expect([...unlockedRewards(zero)].sort()).toEqual([...free].sort());
    const u = unlockedRewards({ ...zero, flights: 50, hexes: 260, in_club: true });
    expect([...u].sort()).toEqual([...free, 'aviator', 'bronze-wings', 'club-colours', 'silver-wings',
      'runway', 'cloud-nine', 'contours', 'colour-sunrise', 'colour-glacier', 'colour-midnight'].sort());
  });
  it('gives a new title every 5 explorer levels, in order', () => {
    expect(TITLES.map((t) => t.level)).toEqual(TITLES.map((_, i) => 5 * (i + 1)));
    expect(TITLES.slice(0, 3).map((t) => t.label)).toEqual(['Aviator', 'Navigator', 'Pathfinder']);
    const titlesAt = (hexes: number) => TITLES.filter((t) => unlockedRewards({ ...zero, hexes }).has(t.id)).map((t) => t.id);
    expect(explorerLevel(159).level).toBe(4);
    expect(titlesAt(159)).toEqual([]);
    expect(titlesAt(160)).toEqual(['aviator']); // level 5
    expect(titlesAt(810)).toEqual(['aviator', 'navigator']); // level 10
    expect(titlesAt(1e9)).toHaveLength(TITLES.length);
    expect(rewardRule('level-10')).toEqual({ stat: 'hexes', threshold: levelHexes(10) });
    expect(nextTitle(4)?.id).toBe('aviator');
    expect(nextTitle(5)?.id).toBe('navigator');
    expect(nextTitle(60)).toBeNull();
  });
  it('draws the three wings in their own metal, so a banner colour never makes them look alike', () => {
    const wings = FRAMES.filter((f) => f.look.trim === 'wings');
    expect(wings.map((f) => f.look.metal)).toEqual(['bronze', 'silver', 'gold']);
  });
  it('gives every banner colour a two-stop gradient in hex', () => {
    for (const c of COLOURS) for (const x of c.colors) expect(x, c.id).toMatch(/^#[0-9A-F]{6}$/i);
    expect(rewardRule('free')).toEqual({ stat: 'flights', threshold: 0 });
  });
  it('maps milestones to the stat and threshold the server checks', () => {
    expect(rewardRule('logbook-50')).toEqual({ stat: 'flights', threshold: 50 });
    expect(rewardRule('club-1')).toEqual({ stat: 'in_club', threshold: 1 });
    expect(rewardRule('explorer-1000')).toEqual({ stat: 'hexes', threshold: 1000 });
  });
  it('has nothing for speed, altitude, hours or streaks, and nothing for sale', () => {
    const text = [...TITLES, ...FRAMES, ...COLOURS].map((r) => r.label).join(' ').toLowerCase();
    for (const bad of ['speed', 'fast', 'altitude', 'high', 'low', 'streak', 'hours', 'barnstorm', 'ace']) expect(text).not.toMatch(new RegExp(`\\b${bad}\\b`));
  });
});
