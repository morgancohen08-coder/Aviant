import { gridDisk, latLngToCell } from 'h3-js';
import { describe, expect, it } from 'vitest';
import { mapReplayFrame, planMapReplay, type MapReplayInput } from '../src/index.ts';

const asText = (h: string) => BigInt('0x' + h).toString();
// A row of neighbouring hexes near Springbank.
const centre = latLngToCell(51.1, -114.37, 7);
const ring = gridDisk(centre, 2).slice(0, 8);
const c = (i: number) => asText(ring[i]!);

describe('login replay', () => {
  const input: MapReplayInput = {
    pilots: [{ k: 0, seed: 'a', name: 'Ann', emblem: null }, { k: 1, seed: 'b', name: 'Bob', emblem: null }],
    legs: [
      // Ann takes hexes 0, 1 and 2 (hex 1 was mine).
      { pilot: 0, cells: [{ c: c(0), o: 10 }, { c: c(1), o: 11 }, { c: c(2), o: 12 }] },
      // Bob flew hex 1 earlier in the month than Ann (uploaded later): Ann still ends up with it.
      { pilot: 1, cells: [{ c: c(3), o: 5 }, { c: c(1), o: 6 }, { c: c(4), o: null }] },
    ],
    before: [{ c: c(1), mine: true, o: 2 }, { c: c(3), mine: true, o: 3 }],
  };
  const plan = planMapReplay(input);

  it('starts with the map as it was', () => {
    const f = mapReplayFrame(plan, 0);
    expect(new Set(plan.touched)).toEqual(new Set([ring[0], ring[1], ring[2], ring[3]]));
    expect(f.cells.map((x) => [x.cell, x.mine]).sort()).toEqual([[ring[1], true], [ring[3], true]].sort());
    expect(f.planes).toHaveLength(0);
    expect(f.done).toBe(false);
    const first = mapReplayFrame(plan, plan.legs[0]!.startMs + 1);
    expect(first.planes.map((p) => p.pilot)).toEqual([0]);
  });

  it('ends with the map as it is now, whatever order the legs play in', () => {
    const f = mapReplayFrame(plan, plan.totalMs);
    expect(f.done).toBe(true);
    expect(f.planes).toHaveLength(0);
    const byCell = new Map(f.cells.map((x) => [x.cell, x.mine]));
    expect(byCell.get(ring[0]!)).toBe(false);
    expect(byCell.get(ring[1]!)).toBe(false);
    expect(byCell.get(ring[3]!)).toBe(false);
    // A hex crossed without changing hands isn't drawn by the replay.
    expect(byCell.has(ring[4]!)).toBe(false);
    expect(f.cells.every((x) => !x.fresh)).toBe(true);
  });

  it('flips a hex as the aircraft reaches it, and marks it fresh for a moment', () => {
    const leg = plan.legs[0]!;
    // Just past the second hex.
    const t = leg.startMs + leg.durationMs / 2 + 20;
    const f = mapReplayFrame(plan, t);
    const byCell = new Map(f.cells.map((x) => [x.cell, x]));
    expect(byCell.get(ring[0]!)!.mine).toBe(false);
    expect(byCell.get(ring[1]!)!.mine).toBe(false);
    expect(byCell.get(ring[1]!)!.fresh).toBe(true);
    expect(byCell.has(ring[2]!)).toBe(false);
    expect(f.trails[0]!.length).toBeGreaterThanOrEqual(2);
  });

  it('points the aircraft along its path and keeps the replay short', () => {
    const one = planMapReplay({ pilots: [], legs: [{ pilot: 0, cells: [{ c: c(0), o: null }, { c: c(1), o: null }] }], before: [] });
    const f = mapReplayFrame(one, one.legs[0]!.startMs + 10);
    expect(f.planes[0]!.heading).toBeGreaterThanOrEqual(0);
    expect(f.planes[0]!.heading).toBeLessThan(360);
    const many = planMapReplay({ pilots: [], legs: Array.from({ length: 40 }, () => ({ pilot: 0, cells: ring.map((h) => ({ c: asText(h), o: null })) })), before: [] });
    expect(many.totalMs).toBeLessThanOrEqual(13_000);
    expect(planMapReplay({ pilots: [], legs: [], before: [] }).totalMs).toBe(0);
  });
});
