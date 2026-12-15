/**
 * Login replay (Morgan): the ranked map starts as it was when the pilot last
 * looked, then each pilot who flew since appears as their own aircraft, flies
 * the hexes they crossed in order, and the hexes change hands as they pass.
 *
 * Pure and runtime-neutral: the server (map_replay) says what changed and in
 * which order; this works out where everything is at a moment of the replay.
 * It never scores anything. The end state is always the map as it stands now,
 * because a change only applies over an older one (the replay's own order).
 */
import { cellToLatLng } from 'h3-js';

/** What map_replay returns. Cells are Postgres bigints as text; `o` is the change's place in the month's replay. */
export interface MapReplayInput {
  pilots: { k: number; seed: string; name: string; emblem: unknown }[];
  legs: { pilot: number; cells: { c: string; o: number | null }[] }[];
  before: { c: string; mine: boolean; o: number }[];
}
export interface ReplayLeg {
  pilot: number;
  /** H3 cells (hex strings) in the order flown. */
  cells: string[];
  /** Hex centres [lon, lat]. */
  path: [number, number][];
  /** Replay order of the change each step made, or null. */
  takes: (number | null)[];
  startMs: number;
  durationMs: number;
}
export interface MapReplayPlan {
  legs: ReplayLeg[];
  /** Hexes that change hands during the replay (draw these from the frame, the rest from the current map). */
  touched: Set<string>;
  before: Map<string, { mine: boolean; o: number }>;
  totalMs: number;
}
export interface ReplayPlane { leg: number; pilot: number; at: [number, number]; heading: number }
export interface MapReplayFrame {
  /** Touched hexes as they stand at this moment; a hex absent here is unheld. `fresh` = just changed hands. */
  cells: { cell: string; mine: boolean; fresh: boolean }[];
  /** Aircraft in the air now. */
  planes: ReplayPlane[];
  /** The hexes each leg has crossed so far, as lines of hex centres. */
  trails: [number, number][][];
  done: boolean;
}

/** Each leg takes 2.5 to 6 s; legs start in the order flown, a little apart, so the whole thing stays under 13 s. */
const STEP_MS = 180;
const LEG_MIN_MS = 2500;
const LEG_MAX_MS = 6000;
const TOTAL_STAGGER_MS = 5000;
const STAGGER_MAX_MS = 900;
/** How long a hex that just changed hands stays bright. */
const FRESH_MS = 700;
/** The map as it was shows a moment before the first aircraft appears. */
const LEAD_MS = 600;
/** The finished picture holds a moment before the replay ends. */
const HOLD_MS = 900;

export const textToCell = (t: string) => BigInt(t).toString(16);

export function planMapReplay(input: MapReplayInput): MapReplayPlan {
  const raw = input.legs.filter((l) => l.cells.length > 0);
  const stagger = raw.length > 1 ? Math.min(STAGGER_MAX_MS, TOTAL_STAGGER_MS / (raw.length - 1)) : 0;
  const touched = new Set<string>();
  const legs: ReplayLeg[] = raw.map((l, i) => {
    const cells = l.cells.map((x) => textToCell(x.c));
    for (let j = 0; j < cells.length; j++) if (l.cells[j]!.o !== null) touched.add(cells[j]!);
    return {
      pilot: l.pilot,
      cells,
      path: cells.map((c) => { const [lat, lon] = cellToLatLng(c); return [lon, lat] as [number, number]; }),
      takes: l.cells.map((x) => x.o),
      startMs: LEAD_MS + Math.round(i * stagger),
      durationMs: Math.min(LEG_MAX_MS, Math.max(LEG_MIN_MS, cells.length * STEP_MS)),
    };
  });
  const before = new Map(input.before.map((b) => [textToCell(b.c), { mine: b.mine, o: b.o }]));
  const end = legs.reduce((m, l) => Math.max(m, l.startMs + l.durationMs), 0);
  return { legs, touched, before, totalMs: legs.length ? end + HOLD_MS : 0 };
}

const bearing = (a: [number, number], b: [number, number]) => {
  const k = Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180);
  return ((Math.atan2((b[0] - a[0]) * k, b[1] - a[1]) * 180) / Math.PI + 360) % 360;
};

/** Where a leg is after `t` ms of replay: steps crossed (−1 before it starts) and the point between hex centres. */
function legAt(l: ReplayLeg, t: number) {
  const n = l.path.length;
  const p = Math.min(1, Math.max(0, (t - l.startMs) / l.durationMs));
  const x = n <= 1 ? 0 : p * (n - 1);
  const i = Math.min(n - 1, Math.floor(x));
  const a = l.path[i]!, b = l.path[Math.min(n - 1, i + 1)]!;
  const f = x - i;
  const at: [number, number] = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  // Heading toward the next hex; at the last hex, keep the last leg's heading.
  const from = i + 1 < n ? a : l.path[Math.max(0, i - 1)]!, to = i + 1 < n ? b : a;
  return { started: t >= l.startMs, finished: p >= 1, crossed: t < l.startMs ? -1 : i, at, heading: n > 1 ? bearing(from, to) : 0 };
}

/** The replay at `t` ms. Past the end it is the finished picture. */
export function mapReplayFrame(plan: MapReplayPlan, t: number): MapReplayFrame {
  const state = new Map(plan.before);
  const changes: { cell: string; o: number; at: number }[] = [];
  const planes: ReplayPlane[] = [];
  const trails: [number, number][][] = [];
  plan.legs.forEach((l, li) => {
    const s = legAt(l, t);
    if (!s.started) return;
    const n = l.path.length;
    for (let j = 0; j <= s.crossed; j++) {
      const o = l.takes[j];
      // When the step was reached, for the brief highlight.
      if (o !== null && o !== undefined) changes.push({ cell: l.cells[j]!, o, at: l.startMs + (n <= 1 ? 0 : (j / (n - 1)) * l.durationMs) });
    }
    trails.push([...l.path.slice(0, s.crossed + 1), s.at]);
    if (!s.finished) planes.push({ leg: li, pilot: l.pilot, at: s.at, heading: s.heading });
  });
  // Apply in the month's order, so the result never depends on how the legs overlap on screen.
  changes.sort((a, b) => a.o - b.o);
  const freshAt = new Map<string, number>();
  for (const c of changes) {
    const cur = state.get(c.cell);
    if (cur && cur.o >= c.o) continue;
    // Replayed flights are other pilots', so a hex they take is never mine.
    state.set(c.cell, { mine: false, o: c.o });
    freshAt.set(c.cell, c.at);
  }
  const cells = [...plan.touched].flatMap((cell) => {
    const s = state.get(cell);
    if (!s) return [];
    const at = freshAt.get(cell);
    return [{ cell, mine: s.mine, fresh: at !== undefined && t - at < FRESH_MS }];
  });
  return { cells, planes, trails, done: t >= plan.totalMs };
}
