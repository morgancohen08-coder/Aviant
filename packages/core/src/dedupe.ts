import { latLngToCell } from 'h3-js';
import { distanceKm } from './geo.ts';
import type { TrackPoint } from './types.ts';

/** SHA-256 of the raw file, hex encoded. Catches the exact same file uploaded twice. */
export async function fileHash(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** One position per whole minute (the first fix in that minute). */
export function minuteSamples(points: TrackPoint[]): Map<number, TrackPoint> {
  const out = new Map<number, TrackPoint>();
  for (const p of points) {
    const m = Math.floor(p.t / 60_000);
    if (!out.has(m)) out.set(m, p);
  }
  return out;
}

/**
 * Format-independent fingerprint: minute-by-minute positions snapped to
 * ~0.5 km hexes. The GPX and KML exports of the same recording usually match,
 * but use sameFlightScore for the reliable check.
 */
export async function trackFingerprint(points: TrackPoint[]): Promise<string> {
  const parts = [...minuteSamples(points)].map(([m, p]) => `${m}:${latLngToCell(p.lat, p.lon, 8)}`);
  return fileHash(parts.join('|'));
}

/**
 * Share of overlapping minutes in which the two tracks were within maxKm of
 * each other. 1 = same aircraft at the same time; used to spot the same
 * flight uploaded twice, or one flight shared to several accounts.
 */
export function sameFlightScore(a: TrackPoint[], b: TrackPoint[], maxKm = 0.5): number {
  const ma = minuteSamples(a), mb = minuteSamples(b);
  let overlap = 0, close = 0;
  for (const [m, p] of ma) {
    const q = mb.get(m);
    if (!q) continue;
    overlap++;
    if (distanceKm(p, q) <= maxKm) close++;
  }
  const shorter = Math.min(ma.size, mb.size);
  return shorter === 0 ? 0 : (close / shorter) * (overlap / shorter >= 0.5 ? 1 : 0);
}
