import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  gameConfig,
  keepRecording,
  newRecorder,
  parseTrackFile,
  processTrackFile,
  recorderIdleCheck,
  recorderStep,
  recordingToGpx,
  speedKt,
  type RecorderState,
  type TrackPoint,
} from '../src/index.ts';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'samples');
const points = (name: string) => parseTrackFile(readFileSync(join(SAMPLES, name))).points.sort((a, b) => a.t - b.t);
const NOW = Date.parse('2026-12-31T00:00:00Z');

/** Parked at a point for `sec` seconds, a fix every 5 s with a little GPS wander. */
function parked(at: TrackPoint, fromT: number, sec: number): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (let s = 5; s <= sec; s += 5) out.push({ lat: at.lat + Math.sin(s) * 0.00001, lon: at.lon + Math.cos(s) * 0.00001, altM: at.altM, t: fromT + s * 1000 });
  return out;
}

/** The phone's day: parked, the track, parked again. */
function day(track: TrackPoint[], before = 600, after = 900): TrackPoint[] {
  const first = track[0]!, last = track[track.length - 1]!;
  return [...parked(first, first.t - (before + 5) * 1000, before), ...track, ...parked(last, last.t, after)];
}

/** Runs fixes through the recorder like the phone does; returns each finished recording. */
function record(fixes: TrackPoint[]): { recordings: TrackPoint[][]; state: RecorderState } {
  let state = newRecorder();
  const recordings: TrackPoint[][] = [];
  let cur: TrackPoint[] | null = null;
  for (const p of fixes) {
    const r = recorderStep(state, p);
    state = r.state;
    for (const e of r.events) {
      if (e.type === 'start') cur = [...e.points];
      else if (e.type === 'append') cur!.push(e.point);
      else { recordings.push(cur!); cur = null; }
    }
  }
  if (cur) recordings.push(cur);
  return { recordings, state };
}

describe('auto-record', () => {
  it('records circuits as one flight that starts and ends on the ground', () => {
    const track = points('cybw-circuits.gpx');
    const { recordings, state } = record(day(track));
    expect(recordings).toHaveLength(1);
    const rec = recordings[0]!;
    // Starts minutes before the take-off roll, so the server sees the ground first.
    const roll = track.findIndex((p, i) => i >= 30 && speedKt(track[i - 30]!, p) >= gameConfig.autoRecord.startSpeedKt);
    expect(track[roll]!.t - rec[0]!.t).toBeGreaterThanOrEqual(240_000);
    expect(rec[rec.length - 1]!.t).toBeGreaterThanOrEqual(track[track.length - 1]!.t);
    expect(state.mode).toBe('idle');
    expect(keepRecording(rec, NOW)).toEqual({ keep: true });
  });

  it('records a cross-country and the server pipeline accepts the GPX it writes', () => {
    const { recordings } = record(day(points('cybw-cyqf.gpx')));
    expect(recordings).toHaveLength(1);
    expect(keepRecording(recordings[0]!, NOW)).toEqual({ keep: true });
    const gpx = recordingToGpx(recordings[0]!, 'Recorded flight');
    const { track, cells } = processTrackFile(gpx, { now: NOW });
    expect(track.stats.airborneSec).toBeGreaterThan(600);
    expect(cells.length).toBeGreaterThan(10);
  });

  it('splits two flights with a full stop between them', () => {
    const a = points('cybw-circuits.gpx');
    const b = points('cybw-cyqf.gpx');
    const shift = a[a.length - 1]!.t + 20 * 60_000 - b[0]!.t;
    const b2 = b.map((p) => ({ ...p, t: p.t + shift, lat: p.lat - b[0]!.lat + a[a.length - 1]!.lat, lon: p.lon - b[0]!.lon + a[a.length - 1]!.lon }));
    const fixes = [...day(a, 600, 0), ...parked(a[a.length - 1]!, a[a.length - 1]!.t, 20 * 60 - 10), ...day(b2, 0, 900)];
    const { recordings } = record(fixes);
    expect(recordings).toHaveLength(2);
    expect(recordings.every((r) => keepRecording(r, NOW).keep)).toBe(true);
  });

  it('drops drives, including over a mountain road', () => {
    for (const name of ['driving-calgary-banff.gpx', 'mountain-drive-cybw-cyba.gpx']) {
      const { recordings } = record(day(points(name)));
      expect(recordings.length).toBeGreaterThan(0);
      for (const r of recordings) expect(keepRecording(r, NOW).keep, name).toBe(false);
    }
  });

  it('drops an airline trip', () => {
    const { recordings } = record(day(points('airliner-yyc-yvr.gpx')));
    expect(recordings.length).toBeGreaterThan(0);
    for (const r of recordings) expect(keepRecording(r, NOW)).toMatchObject({ keep: false });
  });

  it('ends a recording at a long silence', () => {
    const track = points('cybw-cyqf.gpx');
    const half = track.slice(0, Math.floor(track.length / 2));
    const { state } = record(day(half, 600, 0));
    expect(state.mode).toBe('recording');
    const later = state.lastT! + (gameConfig.autoRecord.endGapSec + 1) * 1000;
    expect(recorderIdleCheck(state, later).ended).toBe(true);
    const r = recorderStep(state, { ...track[0]!, t: later });
    expect(r.events).toEqual([{ type: 'end', reason: 'gap' }]);
    expect(r.state.mode).toBe('idle');
  });

  it('stays idle while parked or walking', () => {
    const p = points('cybw-circuits.gpx')[0]!;
    const { recordings, state } = record(parked(p, p.t, 3600));
    expect(recordings).toHaveLength(0);
    expect(state.recent.length).toBeLessThanOrEqual(gameConfig.autoRecord.preRollSec / 5 + 1);
  });
});
