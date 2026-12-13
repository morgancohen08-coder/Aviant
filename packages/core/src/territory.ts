/**
 * The ranked and club maps, replayed from scoring events in the order the
 * hexes were flown. Pure and deterministic: the server recomputes a whole
 * month from scratch, so late uploads, deletions and opt-outs all land in the
 * right place.
 */
import { gameConfig } from './config.ts';

export interface Touch {
  pilot: string;
  /** H3 cell (any stable string key). */
  cell: string;
  /** When the pilot was last in the hex that day while still allowed to claim (ms). */
  at: number;
  flight: string;
  /** The pilot's club at that moment, if any. */
  team?: string | null;
}

export interface RankedChange { cell: string; holder: string; at: number }

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const byTime = (a: Touch, b: Touch) => a.at - b.at || (a.pilot < b.pilot ? -1 : a.pilot > b.pilot ? 1 : 0);

/**
 * Last pilot to fly a hex owns it. Returns every change of hands, in order;
 * the holder at any moment is the latest change at or before it.
 */
export function rankedReplay(touches: Touch[], oncePerDay = gameConfig.ranked.changeHandsOncePerDay): RankedChange[] {
  const state = new Map<string, { holder: string; changedOn: string }>();
  const changes: RankedChange[] = [];
  for (const t of [...touches].sort(byTime)) {
    const cur = state.get(t.cell);
    if (cur?.holder === t.pilot) continue;
    if (cur && oncePerDay && cur.changedOn === day(t.at)) continue;
    state.set(t.cell, { holder: t.pilot, changedOn: day(t.at) });
    changes.push({ cell: t.cell, holder: t.pilot, at: t.at });
  }
  return changes;
}

export interface ClubCell { cell: string; team: string; armor: number; at: number }

/**
 * Club armor. Events are deduplicated per club, aircraft flight, hex and day,
 * so club pilots sharing one aircraft count once.
 */
export function clubReplay(touches: Touch[], maxArmor = gameConfig.clubs.maxArmor): ClubCell[] {
  const seen = new Set<string>();
  const state = new Map<string, ClubCell>();
  for (const t of [...touches].sort(byTime)) {
    if (!t.team) continue;
    const key = `${t.team}|${t.flight}|${t.cell}|${day(t.at)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cur = state.get(t.cell);
    if (!cur) state.set(t.cell, { cell: t.cell, team: t.team, armor: 1, at: t.at });
    else if (cur.team === t.team) state.set(t.cell, { ...cur, armor: Math.min(maxArmor, cur.armor + 1), at: t.at });
    else if (cur.armor > 1) state.set(t.cell, { ...cur, armor: cur.armor - 1, at: t.at });
    else state.set(t.cell, { cell: t.cell, team: t.team, armor: 1, at: t.at }); // never 0: straight to the rival at 1
  }
  return [...state.values()];
}
