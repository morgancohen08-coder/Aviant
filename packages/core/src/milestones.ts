/**
 * Milestones: badges a pilot collects from their own flying, shown on their
 * profile and offered as share cards. Cosmetic only (no points, no standing).
 *
 * Safety (principle 1): every count only goes up. There are no daily streaks,
 * nothing breaks if you don't fly, and nothing rewards speed, altitude, long
 * days or short windows. "Months flown" is a running total, not a streak.
 */
export interface ProgressStats {
  flights: number; hexes: number; airports: number; months_flown: number; km: number;
  takeovers: number; regions: number; crew_flights: number; in_club: boolean;
  /** Lifetime totals for the profile only (never ranked or rewarded). */
  hours?: number; days_flown?: number; first_flight?: string | null;
}

export interface Milestone {
  id: string;
  family: string;
  title: string;
  /** What it takes, in plain words. */
  goal: string;
  earned: boolean;
  /** 0 to 1 toward this milestone. */
  progress: number;
  icon: string;
}

const LADDERS: { family: string; stat: keyof ProgressStats; icon: string; steps: [number, string][]; goal: (n: number) => string }[] = [
  { family: 'Explorer', stat: 'hexes', icon: 'compass', goal: (n) => `Fly over ${n} different hexes`,
    steps: [[25, 'Explorer I'], [100, 'Explorer II'], [250, 'Explorer III'], [500, 'Explorer IV'], [1000, 'Explorer V'], [2500, 'Explorer VI']] },
  { family: 'Stamps', stat: 'airports', icon: 'ribbon', goal: (n) => `Land or depart at ${n} different airports`,
    steps: [[3, 'Stamp Collector I'], [10, 'Stamp Collector II'], [25, 'Stamp Collector III'], [50, 'Stamp Collector IV'], [100, 'Stamp Collector V']] },
  { family: 'Seasons', stat: 'months_flown', icon: 'calendar', goal: (n) => `Fly in ${n} different months (any months, no streak needed)`,
    steps: [[3, 'Three Seasons'], [6, 'Half a Year Aloft'], [12, 'Full Circle'], [24, 'Two Full Circles']] },
  { family: 'Logbook', stat: 'flights', icon: 'book', goal: (n) => `Upload ${n} ${n === 1 ? 'flight' : 'flights'}`,
    steps: [[1, 'First Flight'], [10, 'Ten Flights'], [50, 'Fifty Flights'], [100, 'Century']] },
  { family: 'Rival', stat: 'takeovers', icon: 'flag', goal: (n) => `Take over ${n} ${n === 1 ? 'hex' : 'hexes'} on the ranked map`,
    steps: [[1, 'First Takeover'], [25, 'Border Shifter'], [100, 'Map Maker']] },
  { family: 'Regions', stat: 'regions', icon: 'map', goal: (n) => (n === 1 ? 'Fly through one of the named regions' : `Fly through ${n} of the named regions`),
    steps: [[1, 'Region Visitor'], [3, 'Regional Regular']] },
  { family: 'Crew', stat: 'crew_flights', icon: 'people', goal: (n) => `Join ${n} shared ${n === 1 ? 'flight' : 'flights'} as crew`,
    steps: [[1, 'Shared Cockpit'], [10, 'Trusted Crew']] },
];

export function milestones(s: ProgressStats): Milestone[] {
  const out: Milestone[] = [];
  for (const l of LADDERS) {
    const v = Number(s[l.stat]) || 0;
    for (const [n, title] of l.steps) {
      out.push({ id: `${l.family.toLowerCase()}-${n}`, family: l.family, title, goal: l.goal(n), earned: v >= n, progress: Math.min(1, v / n), icon: l.icon });
    }
  }
  out.push({ id: 'club-1', family: 'Club', title: 'Club Pilot', goal: 'Start or join a club', earned: s.in_club, progress: s.in_club ? 1 : 0, icon: 'shield' });
  return out;
}

/** The next milestone in each family (or the last one, if all earned): what the profile shows. */
export function nextUp(all: Milestone[]): Milestone[] {
  const byFamily = new Map<string, Milestone[]>();
  for (const m of all) byFamily.set(m.family, [...(byFamily.get(m.family) ?? []), m]);
  return [...byFamily.values()].map((ms) => ms.find((m) => !m.earned) ?? ms[ms.length - 1]!);
}

/**
 * Pilot level from exploration only (distinct hexes ever flown): level n needs
 * 10·n² hexes in total, so early levels come quickly and later ones take
 * new country, not more hours over the same ground.
 */
/** Hexes needed to reach a level. */
export const levelHexes = (level: number) => 10 * (Math.max(1, level) - 1) ** 2;

export function explorerLevel(hexes: number): { level: number; current: number; next: number; progress: number } {
  const level = Math.floor(Math.sqrt(Math.max(0, hexes) / 10)) + 1;
  const current = 10 * (level - 1) ** 2, next = 10 * level ** 2;
  return { level, current, next, progress: (hexes - current) / (next - current) };
}
