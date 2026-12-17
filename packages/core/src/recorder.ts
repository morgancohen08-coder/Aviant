/**
 * Auto-record: turns a stream of phone GPS fixes into flight recordings.
 *
 * The phone feeds every fix to `recorderStep`, which says when a recording
 * starts (with the last few minutes of fixes, so it begins on the ground),
 * which fixes belong to it, and when it ends. `keepRecording` then decides
 * whether a finished recording looks like a flight worth uploading; drives
 * and airline trips are dropped on the phone and never leave it.
 *
 * Pure and JSON-serialisable, so the phone can save the state between
 * background wake-ups. Nothing here scores: the server checks and scores an
 * uploaded recording exactly like a file the pilot picked.
 */
import { gameConfig } from './config.ts';
import { FT_PER_M, speedKt } from './geo.ts';
import { TrackError, type TrackPoint } from './types.ts';
import { validateTrack } from './validate.ts';

const cfg = gameConfig.autoRecord;

export interface RecorderState {
  mode: 'idle' | 'recording';
  /** Recent fixes: the pre-roll while idle, the speed window while recording. */
  recent: TrackPoint[];
  /** Start of the current run below flying speed, with its altitude band (recording only). */
  slow: { since: number; minM: number | null; maxM: number | null } | null;
  /** When the current recording started (first fix in it). */
  startedAt: number | null;
  /** Time of the last fix seen. */
  lastT: number | null;
}

export type RecorderEvent =
  | { type: 'start'; points: TrackPoint[] }
  | { type: 'append'; point: TrackPoint }
  | { type: 'end'; reason: 'landed' | 'gap' | 'too-long' };

export function newRecorder(): RecorderState {
  return { mode: 'idle', recent: [], slow: null, startedAt: null, lastT: null };
}

/** Ground speed at `p` from the recent fixes: over about 30 s, or the last fix if older. */
function currentSpeedKt(recent: TrackPoint[], p: TrackPoint): number {
  let ref: TrackPoint | undefined;
  for (let i = recent.length - 1; i >= 0; i--) {
    ref = recent[i];
    if (p.t - ref!.t >= 30_000) break;
  }
  return ref && p.t > ref.t ? speedKt(ref, p) : 0;
}

/** Feed one fix. Returns the new state and what happened, in order. */
export function recorderStep(state: RecorderState, p: TrackPoint): { state: RecorderState; events: RecorderEvent[] } {
  const events: RecorderEvent[] = [];
  let s = state;
  if (s.lastT !== null && p.t <= s.lastT) return { state: s, events }; // repeated or out of order
  // A long silence ends the recording at its last fix; this fix starts afresh.
  if (s.lastT !== null && p.t - s.lastT > cfg.endGapSec * 1000) {
    if (s.mode === 'recording') events.push({ type: 'end', reason: 'gap' });
    s = newRecorder();
  }
  const kt = currentSpeedKt(s.recent, p);

  if (s.mode === 'idle') {
    const recent = [...s.recent.filter((q) => q.t >= p.t - cfg.preRollSec * 1000), p];
    if (kt >= cfg.startSpeedKt) {
      events.push({ type: 'start', points: recent });
      return { state: { mode: 'recording', recent: recent.filter((q) => q.t >= p.t - 60_000), slow: null, startedAt: recent[0]!.t, lastT: p.t }, events };
    }
    return { state: { ...s, recent, lastT: p.t }, events };
  }

  events.push({ type: 'append', point: p });
  const recent = [...s.recent.filter((q) => q.t >= p.t - 60_000), p];
  let slow = s.slow;
  if (kt >= cfg.startSpeedKt) slow = null;
  else {
    const alt = p.altM;
    slow = slow
      ? { since: slow.since, minM: alt === null ? slow.minM : Math.min(slow.minM ?? alt, alt), maxM: alt === null ? slow.maxM : Math.max(slow.maxM ?? alt, alt) }
      : { since: p.t, minM: alt, maxM: alt };
    // Climbing or descending while slow (a hover, a thermal): not on the ground yet.
    if (slow.minM !== null && slow.maxM !== null && (slow.maxM - slow.minM) * FT_PER_M > cfg.endGroundBandFt) slow = { since: p.t, minM: alt, maxM: alt };
  }
  const next: RecorderState = { mode: 'recording', recent, slow, startedAt: s.startedAt, lastT: p.t };
  if (slow && p.t - slow.since >= cfg.endGroundSec * 1000) {
    events.push({ type: 'end', reason: 'landed' });
    return { state: { ...newRecorder(), recent: [p], lastT: p.t }, events };
  }
  if (s.startedAt !== null && p.t - s.startedAt >= cfg.maxHours * 3_600_000) {
    events.push({ type: 'end', reason: 'too-long' });
    return { state: { ...newRecorder(), lastT: p.t }, events };
  }
  return { state: next, events };
}

/** With no new fix: ends a recording that has gone quiet for too long (the app reopened, say). */
export function recorderIdleCheck(state: RecorderState, now: number): { state: RecorderState; ended: boolean } {
  if (state.mode === 'recording' && state.lastT !== null && now - state.lastT > cfg.endGapSec * 1000) return { state: newRecorder(), ended: true };
  return { state, ended: false };
}

export type KeepVerdict = { keep: true } | { keep: false; reason: 'not-a-flight' | 'airliner' | 'no-climb' | 'unreadable' };

/**
 * Whether a finished recording looks like a GA flight worth uploading. Uses
 * the same track checks as the server, plus a quick climb after take-off,
 * which a drive over a mountain pass never makes.
 */
export function keepRecording(points: TrackPoint[], now = Date.now()): KeepVerdict {
  try {
    validateTrack({ format: 'gpx', name: null, points }, { now });
  } catch (e) {
    if (!(e instanceof TrackError)) throw e;
    return { keep: false, reason: e.code === 'AIRLINER' ? 'airliner' : e.code === 'GROUND_TRAVEL' ? 'not-a-flight' : 'unreadable' };
  }
  const sorted = [...points].sort((a, b) => a.t - b.t);
  // First fix at take-off speed, and the ground altitude just before it.
  let i0 = -1;
  for (let i = 1; i < sorted.length; i++) {
    if (speedKt(sorted[i - 1]!, sorted[i]!) >= cfg.startSpeedKt) { i0 = i; break; }
  }
  if (i0 < 0) return { keep: false, reason: 'not-a-flight' };
  const before = sorted.slice(0, i0 + 1).filter((p) => p.altM !== null).map((p) => p.altM!);
  const startM = before.length ? Math.min(...before.slice(-30)) : null;
  if (startM === null) return { keep: false, reason: 'unreadable' };
  const until = sorted[i0]!.t + cfg.earlyClimbSec * 1000;
  const climbed = sorted.some((p) => p.t <= until && p.altM !== null && (p.altM - startM) * FT_PER_M >= cfg.earlyClimbFt);
  return climbed ? { keep: true } : { keep: false, reason: 'no-climb' };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A recording as GPX 1.1, the format the upload pipeline already reads. */
export function recordingToGpx(points: TrackPoint[], name: string): string {
  const pts = points.map((p) =>
    `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${p.altM === null ? '' : `<ele>${p.altM.toFixed(1)}</ele>`}<time>${new Date(p.t).toISOString()}</time></trkpt>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="${esc(gameConfig.appName)} auto-record" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${esc(name)}</name><trkseg>\n${pts.join('\n')}\n</trkseg></trk>\n</gpx>\n`;
}
