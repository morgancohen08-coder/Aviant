/**
 * The post-flight reveal timeline: given what the server returned for a
 * flight, work out when each thing appears as the route draws itself.
 * Pure and runtime-neutral, so the web and native screens share it and it
 * can be tested without a device. It only presents server results; it never
 * scores anything.
 *
 * Progress runs from 0 to 1. The route draws over the first ROUTE_SHARE of
 * it (one vertex per ~5 s of flight, so the pace follows the flight); each
 * hex pops in when the drawn line first enters it; each airport is stamped
 * when the line passes it. The rest is a short hold on the finished picture.
 */
import { latLngToCell } from 'h3-js';

export const ROUTE_SHARE = 0.85;

export interface RevealCell { cell: string; isNew: boolean; taken: boolean; takenFrom: string | null }
export interface RevealAirport { ident: string; name: string; lat: number; lon: number; isNew: boolean }
export interface RevealInput {
  /** Airborne route as lines of [lon, lat], in flight order. */
  route: [number, number][][];
  /** H3 cells (hex strings) in the order they were first crossed. */
  cells: RevealCell[];
  airports: RevealAirport[];
  /** Pilot's totals after this flight. */
  totals: { hexes: number; airports: number };
}
export interface RevealPlan {
  lines: [number, number][][];
  vertexCount: number;
  cells: (RevealCell & { at: number })[];
  airports: (RevealAirport & { at: number })[];
  totalsAfter: { hexes: number; airports: number };
  totalsBefore: { hexes: number; airports: number };
}
export interface RevealFrame {
  lines: [number, number][][];
  /** The point the line has reached, for a marker. */
  head: [number, number] | null;
  cells: (RevealCell & { at: number })[];
  airports: (RevealAirport & { at: number })[];
  counters: { hexes: number; newHexes: number; takeovers: number; newAirports: number; totalHexes: number; totalAirports: number };
  /** Takeovers so far, grouped by previous holder (null name = "another pilot"). */
  takenFrom: { name: string | null; count: number }[];
  done: boolean;
}

const sq = (a: number) => a * a;

export function planReveal(input: RevealInput, resolution: number): RevealPlan {
  const lines = input.route.filter((l) => l.length > 0);
  const flat = lines.flat();
  const n = flat.length;
  const atIndex = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * ROUTE_SHARE);
  const nearest = (lon: number, lat: number) => {
    let best = 0, bestD = Infinity;
    const k = Math.cos((lat * Math.PI) / 180);
    flat.forEach(([x, y], i) => { const d = sq((x - lon) * k) + sq(y - lat); if (d < bestD) { bestD = d; best = i; } });
    return best;
  };

  // First vertex inside each cell.
  const firstIn = new Map<string, number>();
  flat.forEach(([lon, lat], i) => { const c = latLngToCell(lat, lon, resolution); if (!firstIn.has(c)) firstIn.set(c, i); });

  // Cells the vertices skipped between samples follow the previous cell's time,
  // keeping the server's first-crossed order and staying monotonic.
  let last = 0;
  const cells = input.cells.map((c) => {
    const i = firstIn.get(c.cell);
    const at = i === undefined ? last : Math.max(last, atIndex(i));
    last = at;
    return { ...c, at };
  });
  const airports = input.airports
    .map((a) => ({ ...a, at: n ? atIndex(nearest(a.lon, a.lat)) : 0 }))
    .sort((a, b) => a.at - b.at);
  const newHexes = cells.filter((c) => c.isNew).length;
  const newAirports = airports.filter((a) => a.isNew).length;
  return {
    lines, vertexCount: n, cells, airports,
    totalsAfter: input.totals,
    totalsBefore: { hexes: Math.max(0, input.totals.hexes - newHexes), airports: Math.max(0, input.totals.airports - newAirports) },
  };
}

export function revealFrame(plan: RevealPlan, progress: number): RevealFrame {
  const p = Math.min(1, Math.max(0, progress));
  const done = p >= 1;
  // How many route vertices are drawn.
  const shown = done || p >= ROUTE_SHARE ? plan.vertexCount : Math.floor((p / ROUTE_SHARE) * Math.max(0, plan.vertexCount - 1)) + 1;
  const lines: [number, number][][] = [];
  let left = shown;
  let head: [number, number] | null = null;
  for (const l of plan.lines) {
    if (left <= 0) break;
    const part = l.slice(0, left);
    left -= part.length;
    head = part[part.length - 1] ?? head;
    if (part.length >= 2) lines.push(part);
  }
  const visible = <T extends { at: number }>(xs: T[]) => (done ? xs : xs.filter((x) => x.at < p));
  const cells = visible(plan.cells);
  const airports = visible(plan.airports);
  const newHexes = cells.filter((c) => c.isNew).length;
  const newAirports = airports.filter((a) => a.isNew).length;
  const taken = cells.filter((c) => c.taken);
  const byName = new Map<string | null, number>();
  for (const c of taken) byName.set(c.takenFrom, (byName.get(c.takenFrom) ?? 0) + 1);
  return {
    lines, head, cells, airports, done,
    counters: {
      hexes: cells.length, newHexes, takeovers: taken.length, newAirports,
      totalHexes: plan.totalsBefore.hexes + newHexes,
      totalAirports: plan.totalsBefore.airports + newAirports,
    },
    takenFrom: [...byName].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
  };
}
