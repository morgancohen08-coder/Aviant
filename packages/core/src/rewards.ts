/**
 * Rewards that milestones unlock: a title shown under your name, a banner
 * design (frame) and a banner colour behind your profile picture. A few banner
 * colours are free for everyone (milestone "free"). Purely cosmetic: they never touch points or
 * standings, and none can be bought (principle 4).
 *
 * Each reward is tied to one milestone (by its id, "family-threshold"). The
 * server keeps the same list in `public.rewards` and checks it before a pilot
 * can wear a reward; a test keeps the two in step.
 */
import { explorerLevel, levelHexes, milestones, type Milestone, type ProgressStats } from './milestones.ts';

export type RewardKind = 'title' | 'frame' | 'colour';
export interface Reward { id: string; kind: RewardKind; label: string; milestone: string }

/**
 * Titles come with explorer levels (Morgan): a new one every `TITLE_EVERY`
 * levels, in this order. Their milestone id is "level-N".
 */
export const TITLE_EVERY = 5;
const TITLE_LADDER: [string, string][] = [
  ['aviator', 'Aviator'], ['navigator', 'Navigator'], ['pathfinder', 'Pathfinder'], ['trusted-crew', 'Trusted Crew'],
  ['globetrotter', 'Globetrotter'], ['first-officer', 'First Officer'], ['cartographer', 'Cartographer'], ['map-maker', 'Map Maker'],
  ['captain', 'Captain'], ['old-hand', 'Old Hand'], ['ambassador', 'Ambassador'], ['senior-captain', 'Senior Captain'],
];
export const TITLES: (Reward & { level: number })[] = TITLE_LADDER.map(([id, label], i) => {
  const level = TITLE_EVERY * (i + 1);
  return { id, kind: 'title', label, milestone: `level-${level}`, level };
});
/** The next title this pilot can earn, and the level it comes with. */
export const nextTitle = (level: number) => TITLES.find((t) => t.level > level) ?? null;

/** Banner frames: two colours and a trim. Original designs, drawn by the app. */
export type Trim = 'plain' | 'wings' | 'stamps' | 'stars' | 'hex' | 'runway' | 'clouds' | 'contours' | 'compass' | 'contrails' | 'graticule' | 'laurels';
export type Metal = 'bronze' | 'silver' | 'gold';
/** `metal`: the wings are drawn in it, so they stay bronze, silver or gold under any banner colour. */
export interface FrameLook { colors: [string, string]; trim: Trim; metal?: Metal }
export const FRAMES: (Reward & { look: FrameLook })[] = [
  { id: 'bronze-wings', kind: 'frame', label: 'Bronze wings', milestone: 'explorer-25', look: { colors: ['#B87333', '#E3A66B'], trim: 'wings', metal: 'bronze' } },
  { id: 'passport', kind: 'frame', label: 'Passport', milestone: 'stamps-10', look: { colors: ['#1F4E8C', '#6FA3E0'], trim: 'stamps' } },
  { id: 'club-colours', kind: 'frame', label: 'Club colours', milestone: 'club-1', look: { colors: ['#4E9A1C', '#A6DB6E'], trim: 'hex' } },
  { id: 'silver-wings', kind: 'frame', label: 'Silver wings', milestone: 'explorer-250', look: { colors: ['#8E9AAF', '#E4E9F2'], trim: 'wings', metal: 'silver' } },
  { id: 'four-seasons', kind: 'frame', label: 'Four seasons', milestone: 'seasons-12', look: { colors: ['#E0561F', '#5B3FF0'], trim: 'stars' } },
  { id: 'gold-wings', kind: 'frame', label: 'Gold wings', milestone: 'explorer-1000', look: { colors: ['#C99700', '#FFE27A'], trim: 'wings', metal: 'gold' } },
  { id: 'runway', kind: 'frame', label: 'Runway', milestone: 'logbook-1', look: { colors: ['#3A4352', '#6B7689'], trim: 'runway' } },
  { id: 'cloud-nine', kind: 'frame', label: 'Cloud nine', milestone: 'logbook-10', look: { colors: ['#4F8FE8', '#B9D8FF'], trim: 'clouds' } },
  { id: 'contours', kind: 'frame', label: 'Contours', milestone: 'explorer-100', look: { colors: ['#5E7D3A', '#C8D99A'], trim: 'contours' } },
  { id: 'compass-rose', kind: 'frame', label: 'Compass rose', milestone: 'regions-1', look: { colors: ['#14466B', '#4FA3C7'], trim: 'compass' } },
  { id: 'contrails', kind: 'frame', label: 'Contrails', milestone: 'rival-1', look: { colors: ['#2F6FED', '#9CC2FF'], trim: 'contrails' } },
  { id: 'graticule', kind: 'frame', label: 'Graticule', milestone: 'stamps-25', look: { colors: ['#20314F', '#5872A0'], trim: 'graticule' } },
  { id: 'laurels', kind: 'frame', label: 'Laurels', milestone: 'regions-3', look: { colors: ['#6B4E16', '#D9B45B'], trim: 'laurels' } },
];

/** Banner colours: a two-stop gradient, worn with any design (or none). */
export const COLOURS: (Reward & { colors: [string, string] })[] = [
  { id: 'colour-sky', kind: 'colour', label: 'Sky', milestone: 'free', colors: ['#2F6FED', '#8FB8FF'] },
  { id: 'colour-slate', kind: 'colour', label: 'Slate', milestone: 'free', colors: ['#3A4A5E', '#8A9BB0'] },
  { id: 'colour-meadow', kind: 'colour', label: 'Meadow', milestone: 'free', colors: ['#2E8B57', '#9AD9A8'] },
  { id: 'colour-sunrise', kind: 'colour', label: 'Sunrise', milestone: 'logbook-1', colors: ['#F2762E', '#FFD36E'] },
  { id: 'colour-lagoon', kind: 'colour', label: 'Lagoon', milestone: 'stamps-3', colors: ['#00808F', '#7FE3E0'] },
  { id: 'colour-lavender', kind: 'colour', label: 'Lavender', milestone: 'seasons-3', colors: ['#6B5BD2', '#C3B8FF'] },
  { id: 'colour-glacier', kind: 'colour', label: 'Glacier', milestone: 'explorer-100', colors: ['#3F86BF', '#CFE8FF'] },
  { id: 'colour-copper', kind: 'colour', label: 'Copper', milestone: 'crew-1', colors: ['#7A3B12', '#D98A4E'] },
  { id: 'colour-crimson', kind: 'colour', label: 'Crimson', milestone: 'rival-1', colors: ['#A3122A', '#F27272'] },
  { id: 'colour-midnight', kind: 'colour', label: 'Midnight', milestone: 'logbook-10', colors: ['#0B1630', '#3B4A8A'] },
  { id: 'colour-aurora', kind: 'colour', label: 'Aurora', milestone: 'regions-3', colors: ['#1B2A6B', '#2FC98E'] },
  { id: 'colour-rose-gold', kind: 'colour', label: 'Rose gold', milestone: 'stamps-25', colors: ['#A85C68', '#F4C2C2'] },
  { id: 'colour-royal', kind: 'colour', label: 'Royal', milestone: 'explorer-500', colors: ['#2A1458', '#8E44AD'] },
];

export const REWARDS: Reward[] = [...TITLES, ...FRAMES.map(({ look: _look, ...r }) => r), ...COLOURS.map(({ colors: _c, ...r }) => r)];

/** Stat and threshold behind a milestone id, for the server's copy of the list. */
export function rewardRule(milestoneId: string): { stat: keyof ProgressStats; threshold: number } {
  if (milestoneId === 'free') return { stat: 'flights', threshold: 0 };
  const level = /^level-(\d+)$/.exec(milestoneId);
  if (level) return { stat: 'hexes', threshold: levelHexes(Number(level[1])) };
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
  const level = explorerLevel(stats.hexes).level;
  for (const t of TITLES) if (level >= t.level) earned.add(t.milestone);
  return new Set(REWARDS.filter((r) => r.milestone === 'free' || earned.has(r.milestone)).map((r) => r.id));
}

export const titleLabel = (id: string | null | undefined) => TITLES.find((t) => t.id === id)?.label ?? null;
export const frameLook = (id: string | null | undefined) => FRAMES.find((f) => f.id === id)?.look ?? null;
export const colourStops = (id: string | null | undefined) => COLOURS.find((c) => c.id === id)?.colors ?? null;
