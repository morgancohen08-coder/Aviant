/**
 * Auto-record (store app only): records flights in the background and uploads
 * them after landing, so pilots don't have to export and upload a file.
 *
 * Off until the pilot turns it on in Settings, which asks for "Always" location.
 * While idle the phone asks for coarse fixes only (about every 100 m moved);
 * at take-off speed it switches to full GPS, and back once the aircraft has
 * sat still on the ground for a few minutes (`recorderStep` in core decides).
 * A finished recording that doesn't look like a flight (a drive, an airline
 * trip) is deleted on the phone and never leaves it (`keepRecording`). A kept
 * one is saved as a GPX file and uploaded like any other, with the aircraft
 * set in Settings; if that fails (no signal, signed out) it waits and is tried
 * again the next time the app opens. Nothing is shown or sent while flying
 * (principle 2): no notification, nothing to tap.
 *
 * The website can't record in the background, so lib/autoRecord.web.ts says
 * "unsupported" and Settings hides the section.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Directory, File, Paths } from 'expo-file-system';
import {
  AIRCRAFT_CLASSES, keepRecording, newRecorder, recorderIdleCheck, recorderStep, recordingToGpx,
  type AircraftClass, type RecorderState, type TrackPoint,
} from '@airspace/core';
import { supabase } from './supabase';
import { uploadTrack } from './upload';

export type AutoRecordState = 'unsupported' | 'off' | 'denied' | 'on';
export interface AutoRecordPrefs { enabled: boolean; registration: string; cls: AircraftClass }

const TASK = 'aviant-auto-record';
const PREFS_KEY = 'aviant.autoRecord.v1';
const DEFAULT_PREFS: AutoRecordPrefs = { enabled: false, registration: '', cls: 'trainer' };

const dir = () => new Directory(Paths.document, 'auto-record');
const pendingDir = () => new Directory(dir(), 'pending');
const stateFile = () => new File(dir(), 'state.json');
const recordingFile = () => new File(dir(), 'recording.ndjson');

// ---- Preferences (on this device only) ----

function readPrefs(): AutoRecordPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_KEY);
    const p = raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } as AutoRecordPrefs : DEFAULT_PREFS;
    return { enabled: !!p.enabled, registration: String(p.registration ?? ''), cls: (AIRCRAFT_CLASSES as readonly string[]).includes(p.cls) ? p.cls : 'trainer' };
  } catch { return DEFAULT_PREFS; }
}
let prefs = readPrefs();
const listeners = new Set<() => void>();
function setPrefs(patch: Partial<AutoRecordPrefs>) {
  prefs = { ...prefs, ...patch };
  try { globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* keep in memory */ }
  listeners.forEach((l) => l());
}
export function useAutoRecordPrefs(): AutoRecordPrefs {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => prefs, () => prefs);
}
/** The aircraft recorded flights are uploaded with (registration for the ADS-B check, and class). */
export function setAutoRecordAircraft(registration: string, cls: AircraftClass) { setPrefs({ registration, cls }); }

// ---- Location modes ----

/** Idle: cheap fixes while the phone moves, enough to notice a take-off roll and keep a few minutes before it. */
const IDLE: Location.LocationTaskOptions = {
  accuracy: Location.Accuracy.Balanced,
  distanceInterval: 100,
  timeInterval: 10_000,
  activityType: Location.ActivityType.Airborne,
  pausesUpdatesAutomatically: false,
  showsBackgroundLocationIndicator: false,
  foregroundService: { notificationTitle: 'Ready to record flights', notificationBody: 'Turn off in Aviant › Settings.', killServiceOnDestroy: false },
};
/** Recording: full GPS, a fix every second or two. */
const RECORDING: Location.LocationTaskOptions = {
  ...IDLE,
  accuracy: Location.Accuracy.BestForNavigation,
  distanceInterval: 0,
  timeInterval: 1_000,
};

async function startUpdates(mode: 'idle' | 'recording') {
  await Location.startLocationUpdatesAsync(TASK, mode === 'idle' ? IDLE : RECORDING);
}

// ---- Recorder state on disk (the task may be woken in a fresh JS runtime) ----

function ensureDirs() {
  if (!dir().exists) dir().create({ intermediates: true, idempotent: true });
  if (!pendingDir().exists) pendingDir().create({ intermediates: true, idempotent: true });
}
function loadState(): RecorderState {
  try { return stateFile().exists ? JSON.parse(stateFile().textSync()) as RecorderState : newRecorder(); } catch { return newRecorder(); }
}
function saveState(s: RecorderState) { stateFile().write(JSON.stringify(s)); }
function appendPoints(points: TrackPoint[]) {
  if (!points.length) return;
  const f = recordingFile();
  if (!f.exists) f.create();
  f.write(points.map((p) => JSON.stringify(p)).join('\n') + '\n', { append: true });
}
function readRecording(): TrackPoint[] {
  const f = recordingFile();
  if (!f.exists) return [];
  return f.textSync().split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as TrackPoint]; } catch { return []; } });
}

/** A recording has ended: keep it as a pending upload if it looks like a flight, otherwise delete it. */
function finishRecording() {
  const points = readRecording();
  if (recordingFile().exists) recordingFile().delete();
  if (!points.length || !keepRecording(points).keep) return;
  const day = new Date(points[0]!.t).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const file = new File(pendingDir(), `auto-${day}Z.gpx`);
  if (file.exists) file.delete();
  file.create();
  file.write(recordingToGpx(points, `Recorded flight ${day}Z`));
}

let busy: Promise<void> = Promise.resolve();
/** One batch of fixes at a time, in order. */
function serial(fn: () => Promise<void>): Promise<void> {
  busy = busy.then(fn, fn).catch(() => {});
  return busy;
}

async function handleFixes(locations: Location.LocationObject[]) {
  ensureDirs();
  let state = loadState();
  const before = state.mode;
  let buffer: TrackPoint[] = [];
  let ended = false;
  const fixes = [...locations].sort((a, b) => a.timestamp - b.timestamp);
  for (const l of fixes) {
    // Skip fixes too rough to tell a take-off from GPS wander.
    if (l.coords.accuracy !== null && l.coords.accuracy > 200) continue;
    const r = recorderStep(state, { lat: l.coords.latitude, lon: l.coords.longitude, altM: l.coords.altitude ?? null, t: l.timestamp });
    state = r.state;
    for (const e of r.events) {
      if (e.type === 'start') buffer = [...e.points];
      else if (e.type === 'append') buffer.push(e.point);
      else { appendPoints(buffer); buffer = []; finishRecording(); ended = true; }
    }
  }
  appendPoints(buffer);
  saveState(state);
  if (state.mode !== before || ended) await startUpdates(state.mode).catch(() => {});
  if (ended) await uploadPending().catch(() => {});
}

if (Platform.OS !== 'web') {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    await serial(() => handleFixes(data.locations));
  });
}

// ---- Uploads ----

let uploading = false;
/** Uploads recordings waiting on this phone. Returns how many went up. */
export async function uploadPending(): Promise<number> {
  if (uploading) return 0;
  uploading = true;
  let sent = 0;
  try {
    if (!pendingDir().exists) return 0;
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) return 0;
    for (const item of pendingDir().list()) {
      if (!(item instanceof File) || !item.name.endsWith('.gpx')) continue;
      try {
        await uploadTrack(userId, await item.bytes(), item.name, prefs.registration, prefs.cls);
        item.delete();
        sent++;
      } catch { break; /* no signal or over the upload limit: try again on the next open */ }
    }
  } finally { uploading = false; }
  return sent;
}

// ---- Turning it on and off ----

export async function autoRecordState(): Promise<AutoRecordState> {
  if (!(await Location.isBackgroundLocationAvailableAsync().catch(() => false))) return 'unsupported';
  if (!prefs.enabled) return 'off';
  const bg = await Location.getBackgroundPermissionsAsync();
  return bg.granted ? 'on' : 'denied';
}

/** Asks for "Always" location and starts listening. Call from a tap. */
export async function enableAutoRecord(): Promise<AutoRecordState> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) return 'denied';
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (!bg.granted) return 'denied';
  setPrefs({ enabled: true });
  ensureDirs();
  saveState(newRecorder());
  await startUpdates('idle');
  return 'on';
}

/** Stops listening and deletes any recording in progress. Pending flights stay unless `discardPending`. */
export async function disableAutoRecord(discardPending = false): Promise<void> {
  setPrefs({ enabled: false });
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(TASK).catch(() => {});
  await serial(async () => {
    if (recordingFile().exists) recordingFile().delete();
    if (stateFile().exists) stateFile().delete();
    if (discardPending && pendingDir().exists) pendingDir().delete();
  });
}

/**
 * On every app open: end a recording that went quiet (the phone was off),
 * make sure the listener runs if the pilot turned it on, and upload waiting flights.
 */
export function useAutoRecordSync(): void {
  useEffect(() => {
    const sync = () => serial(async () => {
      if (!prefs.enabled) return;
      ensureDirs();
      const { state, ended } = recorderIdleCheck(loadState(), Date.now());
      if (ended) { finishRecording(); saveState(state); }
      const granted = (await Location.getBackgroundPermissionsAsync()).granted;
      if (!granted) return;
      if (!(await Location.hasStartedLocationUpdatesAsync(TASK))) await startUpdates(state.mode);
    }).then(() => uploadPending()).then(() => {}, () => {});
    sync();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') sync(); });
    return () => sub.remove();
  }, []);
}
