import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gameConfig, parseOurAirports, planReveal, processTrackFile, revealFrame, ROUTE_SHARE, type RevealInput } from '../src/index.ts';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'samples');
const airports = parseOurAirports(readFileSync(join(SAMPLES, 'airports/ourairports-alberta.csv'), 'utf8'));

/** Build what the server would return for a sample flight (route sampled every 5 s, like flight_tracks). */
function inputFor(name: string, opts: { known?: number; takenFrom?: (string | null)[] } = {}): RevealInput {
  const { track, cells } = processTrackFile(readFileSync(join(SAMPLES, name)), { now: Date.parse('2026-12-12T00:00:00Z') });
  const route = track.segments.filter((s) => s.airborne).map((s) => {
    const out: [number, number][] = [];
    let lastT = -Infinity;
    s.points.forEach((p, i) => { if (p.t - lastT >= 5000 || i === s.points.length - 1) { out.push([p.lon, p.lat]); lastT = p.t; } });
    return out;
  });
  const known = opts.known ?? 0;
  const taken = opts.takenFrom ?? [];
  const apts = ['CYBW', 'CYQF'].map((id) => airports.find((a) => a.ident === id)!);
  return {
    route,
    cells: cells.map((c, i) => ({ cell: c.cell, isNew: i >= known, taken: i < taken.length, takenFrom: taken[i] ?? null })),
    // Server order is by first visit, but the plan must not rely on it.
    airports: [apts[1]!, apts[0]!].map((a) => ({ ident: a.ident, name: a.name, lat: a.lat, lon: a.lon, isNew: a.ident === 'CYQF' })),
    totals: { hexes: 500, airports: 7 },
  };
}

describe('post-flight reveal timeline', () => {
  const input = inputFor('cybw-cyqf.gpx', { known: 10, takenFrom: ['Ana', 'Ana', null] });
  const plan = planReveal(input, gameConfig.hex.resolution);

  it('pops hexes in the order they were first crossed, all while the route draws', () => {
    expect(plan.cells.map((c) => c.cell)).toEqual(input.cells.map((c) => c.cell));
    for (let i = 1; i < plan.cells.length; i++) expect(plan.cells[i]!.at).toBeGreaterThanOrEqual(plan.cells[i - 1]!.at);
    expect(plan.cells.at(-1)!.at).toBeLessThanOrEqual(ROUTE_SHARE);
    // Spread over the flight, not bunched at the start.
    expect(plan.cells.at(-1)!.at).toBeGreaterThan(ROUTE_SHARE * 0.9);
  });

  it('stamps the departure airport before the destination', () => {
    expect(plan.airports.map((a) => a.ident)).toEqual(['CYBW', 'CYQF']);
    expect(plan.airports[0]!.at).toBeLessThan(0.05);
    expect(plan.airports[1]!.at).toBeGreaterThan(ROUTE_SHARE * 0.95);
  });

  it('starts empty, with totals as they were before the flight', () => {
    const f = revealFrame(plan, 0);
    expect(f.lines).toEqual([]);
    expect(f.counters.newHexes).toBe(0);
    expect(f.cells).toEqual([]);
    expect(f.airports).toEqual([]);
    expect(f.counters.totalHexes).toBe(500 - (input.cells.length - 10));
    expect(f.counters.totalAirports).toBe(6);
    expect(f.done).toBe(false);
  });

  it('grows the line, hexes and counters monotonically', () => {
    let prev = revealFrame(plan, 0);
    for (let p = 0.05; p <= 1.0001; p += 0.05) {
      const f = revealFrame(plan, p);
      expect(f.cells.length).toBeGreaterThanOrEqual(prev.cells.length);
      expect(f.counters.totalHexes).toBeGreaterThanOrEqual(prev.counters.totalHexes);
      expect(f.lines.flat().length).toBeGreaterThanOrEqual(prev.lines.flat().length);
      prev = f;
    }
    const mid = revealFrame(plan, ROUTE_SHARE / 2);
    expect(mid.cells.length).toBeGreaterThan(0);
    expect(mid.cells.length).toBeLessThan(plan.cells.length);
    expect(mid.head).not.toBeNull();
  });

  it('ends on the full picture with the server totals', () => {
    const f = revealFrame(plan, 1);
    expect(f.done).toBe(true);
    expect(f.cells.length).toBe(input.cells.length);
    expect(f.lines.flat().length).toBe(input.route.flat().length);
    expect(f.counters).toEqual({
      hexes: input.cells.length, newHexes: input.cells.length - 10, takeovers: 3, newAirports: 1, totalHexes: 500, totalAirports: 7,
    });
    expect(f.takenFrom).toEqual([{ name: 'Ana', count: 2 }, { name: null, count: 1 }]);
  });

  it('shows a flight with nothing new as a plain replay', () => {
    const again = planReveal(inputFor('cybw-cyqf.gpx', { known: 10_000 }), gameConfig.hex.resolution);
    const f = revealFrame(again, 1);
    expect(f.counters.newHexes).toBe(0);
    expect(f.counters.totalHexes).toBe(500);
    expect(f.takenFrom).toEqual([]);
  });

  it('copes with an empty route', () => {
    const empty = planReveal({ route: [], cells: [], airports: [], totals: { hexes: 0, airports: 0 } }, 7);
    expect(revealFrame(empty, 0.5).lines).toEqual([]);
    expect(revealFrame(empty, 1).done).toBe(true);
  });
});
