import { describe, expect, it } from 'vitest';
import { isDaylight, sunElevation } from '../src/sun.ts';

// Springbank (CYBW). Local time is UTC-7 in winter (MST), UTC-6 in summer (MDT).
const CYBW = { lat: 51.1031, lon: -114.374 };

describe('sun', () => {
  it('is high at local noon in June and below the horizon at local midnight', () => {
    expect(sunElevation(new Date('2026-06-21T19:30:00Z'), CYBW.lat, CYBW.lon)).toBeGreaterThan(55); // 13:30 MDT
    expect(sunElevation(new Date('2026-06-21T07:00:00Z'), CYBW.lat, CYBW.lon)).toBeLessThan(-5); // 01:00 MDT
  });
  it('is low at noon in December (about 15 degrees at 51 N)', () => {
    const el = sunElevation(new Date('2026-12-21T19:40:00Z'), CYBW.lat, CYBW.lon); // ~12:40 MST, solar noon
    expect(el).toBeGreaterThan(13);
    expect(el).toBeLessThan(17);
  });
  it('calls a winter afternoon day and a winter evening night', () => {
    expect(isDaylight(new Date('2026-12-13T19:22:00Z'), CYBW.lat, CYBW.lon)).toBe(true); // 12:22 MST
    expect(isDaylight(new Date('2026-12-14T02:00:00Z'), CYBW.lat, CYBW.lon)).toBe(false); // 19:00 MST
    expect(isDaylight(new Date('2026-12-13T15:30:00Z'), CYBW.lat, CYBW.lon)).toBe(true); // 08:30 MST, civil twilight
  });
  it('works on the other side of the world', () => {
    expect(isDaylight(new Date('2026-12-13T03:00:00Z'), -33.87, 151.21)).toBe(true); // Sydney, 14:00 local
    expect(isDaylight(new Date('2026-12-13T15:00:00Z'), -33.87, 151.21)).toBe(false); // 02:00 local
  });
});
