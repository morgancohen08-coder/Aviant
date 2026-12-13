/**
 * Where the sun is, for the app's Auto appearance: light by day, dark by night
 * at the pilot's home airport. NOAA's low-precision solar position (good to a
 * fraction of a degree, plenty for a colour scheme). Runtime-neutral.
 */

const RAD = Math.PI / 180;

/** Sun elevation above the horizon in degrees at a time and place. */
export function sunElevation(at: Date, lat: number, lon: number): number {
  const jd = at.getTime() / 86_400_000 + 2_440_587.5;
  const n = jd - 2_451_545.0; // days since J2000.0
  const L = (280.46 + 0.9856474 * n) % 360; // mean longitude
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD; // mean anomaly
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD; // ecliptic longitude
  const eps = (23.439 - 0.0000004 * n) * RAD; // obliquity
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24; // hours
  const ha = ((gmst * 15 + lon) * RAD) - ra; // local hour angle
  const sinEl = Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha);
  return Math.asin(Math.max(-1, Math.min(1, sinEl))) / RAD;
}

/**
 * Daylight, counting civil twilight as day (sun above -6 degrees): the light
 * scheme lasts until it's actually dark outside.
 */
export const isDaylight = (at: Date, lat: number, lon: number) => sunElevation(at, lat, lon) > -6;
