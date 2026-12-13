/**
 * Rewards that milestones unlock: a title shown under your name and a banner
 * frame around your profile hero. Purely cosmetic: they never touch points or
 * standings, and none can be bought (principle 4).
 *
 * Each reward is tied to one milestone (by its id, "family-threshold"). The
 * server keeps the same list in `public.rewards` and checks it before a pilot
 * can wear a reward; a test keeps the two in step.
 */
import { milestones, type Milestone, type ProgressStats } from './milestones.ts';

export type RewardKind = 'title' | 'frame';
export interface Reward { id: string; kind: RewardKind; label: string; milestone: string }

export const TITLES: Reward[] = [
  { id: 'aviator', kind: 'title', label: 'Aviator', milestone: 'logbook-1' },
  { id: 'navigator', kind: 'title', label: 'Navigator', milestone: 'explorer-100' },
  { id: 'globetrotter', kind: 'title', label: 'Globetrotter', milestone: 'stamps-10' },
  { id: 'first-officer', kind: 'title', label: 'First Officer', milestone: 'logbook-10' },
  { id: 'pathfinder', kind: 'title', label: 'Pathfinder', milestone: 'explorer-500' },
  { id: 'old-hand', kind: 'title', label: 'Old Hand', milestone: 'seasons-12' },
  { id: 'captain', kind: 'title', label: 'Captain', milestone: 'logbook-50' },
  { id: 'cartographer', kind: 'title', label: 'Cartographer', milestone: 'explorer-1000' },
  { id: 'trusted-crew', kind: 'title', label: 'Trusted Crew', milestone: 'crew-10' },
  { id: 'map-maker', kind: 'title', label: 'Map Maker', milestone: 'rival-100' },
  { id: 'senior-captain', kind: 'title', label: 'Senior Captain', milestone: 'logbook-100' },
  { id: 'ambassador', kind: 'title', label: 'Ambassador', milestone: 'stamps-50' },
];

/** Banner frames: two colours and a trim. Original designs, drawn by the app. */
export interface FrameLook { colors: [string, string]; trim: 'plain' | 'wings' | 'stamps' | 'stars' | 'hex' }
export const FRAMES: (Reward & { look: FrameLook })[] = [
  { id: 'bronze-wings', kind: 'frame', label: 'Bronze wings', milestone: 'explorer-25', look: { colors: ['#B87333', '#E3A66B'], trim: 'wings' } },
  { id: 'passport', kind: 'frame', label: 'Passport', milestone: 'stamps-10', look: { colors: ['#1F4E8C', '#6FA3E0'], trim: 'stamps' } },
  { id: 'club-colours', kind: 'frame', label: 'Club colours', milestone: 'club-1', look: { colors: ['#4E9A1C', '#A6DB6E'], trim: 'hex' } },
  { id: 'silver-wings', kind: 'frame', label: 'Silver wings', milestone: 'explorer-250', look: { colors: ['#8E9AAF', '#E4E9F2'], trim: 'wings' } },
  { id: 'four-seasons', kind: 'frame', label: 'Four seasons', milestone: 'seasons-12', look: { colors: ['#E0561F', '#5B3FF0'], trim: 'stars' } },
  { id: 'gold-wings', kind: 'frame', label: 'Gold wings', milestone: 'explorer-1000', look: { colors: ['#C99700', '#FFE27A'], trim: 'wings' } },
];

export const REWARDS: Reward[] = [...TITLES, ...FRAMES.map(({ look: _look, ...r }) => r)];

/** Stat and threshold behind a milestone id, for the server's copy of the list. */
export function rewardRule(milestoneId: string): { stat: keyof ProgressStats; threshold: number } {
  const zero: ProgressStats = { flights: 0, hexes: 0, airports: 0, months_flown: 0, km: 0, takeovers: 0, regions: 0, crew_flights: 0, in_club: false };
  const m = milestones(zero).find((x) => x.id === milestoneId);
  if (!m) throw new Error(`Unknown milestone ${milestoneId}`);
  if (m.family === 'Club') return { stat: 'in_club', threshold: 1 };
  const stat = ({ Explorer: 'hexes', Stamps: 'airports', Seasons: 'months_flown', Logbook: 'flights', Rival: 'takeovers', Regions: 'regions', Crew: 'crew_flights' } as const)[m.family as 'Explorer'];
  return { stat, threshold: Number(milestoneId.split('-').pop()) };
}

/** The reward a milestone unlocks, if any (shown on its achievement tile). */
export const rewardsFor = (m: Milestone) => REWARDS.filter((r) => r.milestone === m.id);

/** Rewards this pilot has unlocked. */
export function unlockedRewards(stats: ProgressStats): Set<string> {
  const earned = new Set(milestones(stats).filter((m) => m.earned).map((m) => m.id));
  return new Set(REWARDS.filter((r) => earned.has(r.milestone)).map((r) => r.id));
}

export const titleLabel = (id: string | null | undefined) => TITLES.find((t) => t.id === id)?.label ?? null;
export const frameLook = (id: string | null | undefined) => FRAMES.find((f) => f.id === id)?.look ?? null;
