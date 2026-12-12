import type { TrackPoint } from './types.ts';

const EARTH_RADIUS_KM = 6371.0088;
export const KM_PER_NM = 1.852;
export const FT_PER_M = 3.28084;

const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Ground speed between two fixes in knots (Infinity if no time elapsed). */
export function speedKt(a: TrackPoint, b: TrackPoint): number {
  const dtH = (b.t - a.t) / 3_600_000;
  const nm = distanceKm(a, b) / KM_PER_NM;
  if (dtH <= 0) return nm === 0 ? 0 : Infinity;
  return nm / dtH;
}

/** Point at fraction f along the great circle from a to b. */
export function interpolate(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
  f: number,
): { lat: number; lon: number } {
  const φ1 = toRad(a.lat), λ1 = toRad(a.lon), φ2 = toRad(b.lat), λ2 = toRad(b.lon);
  const δ = distanceKm(a, b) / EARTH_RADIUS_KM;
  if (δ === 0) return { lat: a.lat, lon: a.lon };
  const A = Math.sin((1 - f) * δ) / Math.sin(δ);
  const B = Math.sin(f * δ) / Math.sin(δ);
  const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
  const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
  const z = A * Math.sin(φ1) + B * Math.sin(φ2);
  return { lat: toDeg(Math.atan2(z, Math.sqrt(x * x + y * y))), lon: toDeg(Math.atan2(y, x)) };
}
