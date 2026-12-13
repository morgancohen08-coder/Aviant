/** The Flightradar24 adapter against a stand-in fetch (no key exists yet). */
import { describe, expect, it } from 'vitest';
import { Fr24Provider, Fr24Error, adsbFromEnv, fr24Time } from '../src/fr24.ts';

const from = Date.parse('2026-11-28T15:00:00Z');
const to = Date.parse('2026-11-28T17:00:00Z');

function stub(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchFn = async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, headers: init.headers });
    const path = new URL(url).pathname;
    const r = routes[path] ?? { status: 404, body: { message: 'not found' } };
    const status = r.status ?? 200;
    return { ok: status < 400, status, json: async () => r.body, text: async () => JSON.stringify(r.body) };
  };
  return { calls, fetchFn };
}

describe('Flightradar24 adapter', () => {
  it('finds the aircraft’s flights by registration, then fetches their tracks', async () => {
    const { calls, fetchFn } = stub({
      '/api/flight-summary/light': { body: { data: [{ fr24_id: '3a1b2c', reg: 'C-GABC' }] } },
      '/api/flight-tracks': { body: [{ fr24_id: '3a1b2c', tracks: [
        { timestamp: '2026-11-28T15:30:00Z', lat: 51.1, lon: -114.4, alt: 5000, gspeed: 100, vspeed: 0, track: 90, squawk: '1200', source: 'ADSB' },
        { timestamp: '2026-11-28T15:29:00Z', lat: 51.0, lon: -114.3, alt: 4900, gspeed: 100, vspeed: 0, track: 90, squawk: '1200', source: 'ADSB' },
        { timestamp: '2026-11-28T19:00:00Z', lat: 52, lon: -115, alt: 0, gspeed: 0, vspeed: 0, track: 0, squawk: '1200', source: 'ADSB' },
      ] }] },
    });
    const pts = await new Fr24Provider('secret-token', fetchFn).fetchTrack(' c-gabc ', from, to);
    expect(pts).toEqual([
      { lat: 51.0, lon: -114.3, altM: null, t: Date.parse('2026-11-28T15:29:00Z') },
      { lat: 51.1, lon: -114.4, altM: null, t: Date.parse('2026-11-28T15:30:00Z') },
    ]); // sorted, and the point outside the window is dropped
    const summary = new URL(calls[0]!.url);
    expect(summary.origin).toBe('https://fr24api.flightradar24.com');
    expect(summary.searchParams.get('registrations')).toBe('C-GABC');
    expect(summary.searchParams.get('flight_datetime_from')).toBe('2026-11-28T15:00:00');
    expect(summary.searchParams.get('flight_datetime_to')).toBe('2026-11-28T17:00:00');
    expect(new URL(calls[1]!.url).searchParams.get('flight_id')).toBe('3a1b2c');
    expect(calls[0]!.headers.Authorization).toBe('Bearer secret-token');
    expect(calls[0]!.headers['Accept-Version']).toBe('v1');
  });

  it('returns null when FR24 has no flight for the aircraft', async () => {
    const { fetchFn } = stub({ '/api/flight-summary/light': { body: { data: [] } } });
    expect(await new Fr24Provider('t', fetchFn).fetchTrack('C-GABC', from, to)).toBeNull();
  });

  it('throws on errors (the worker retries later) without leaking the token', async () => {
    const { fetchFn } = stub({ '/api/flight-summary/light': { status: 402, body: { message: 'Not enough credits' } } });
    const err = await new Fr24Provider('secret-token', fetchFn).fetchTrack('C-GABC', from, to).catch((e) => e);
    expect(err).toBeInstanceOf(Fr24Error);
    expect(err.status).toBe(402);
    expect(err.message).not.toContain('secret-token');
  });

  it('is only switched on by FR24_API_TOKEN', () => {
    expect(adsbFromEnv({})).toBeUndefined();
    expect(adsbFromEnv({ FR24_API_TOKEN: '  ' })).toBeUndefined();
    expect(adsbFromEnv({ FR24_API_TOKEN: 'abc' })?.name).toBe('flightradar24');
    expect(fr24Time(Date.parse('2026-01-02T03:04:05.678Z'))).toBe('2026-01-02T03:04:05');
  });
});
