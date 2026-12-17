/**
 * Flightradar24 API adapter, ready for a key (FR24_API_TOKEN). Not yet run
 * against the real service: no key exists yet.
 *
 * Endpoints, headers and field names come from Flightradar24's own SDKs
 * (github.com/Flightradar24/fr24api-sdk-js and fr24api-sdk-python, MIT), read
 * 2026-12-13:
 *   base https://fr24api.flightradar24.com, headers `Authorization: Bearer <token>`
 *   and `Accept-Version: v1`;
 *   GET /api/flight-summary/light?registrations=..&flight_datetime_from=..&flight_datetime_to=..
 *     -> { data: [{ fr24_id, reg, datetime_takeoff, ... }] }
 *   GET /api/flight-tracks?flight_id=..
 *     -> [{ fr24_id, tracks: [{ timestamp, lat, lon, alt, gspeed, ... }] }]
 * Not verified: the exact registration format FR24 expects (we send it as the
 * pilot typed it, upper case) and the altitude unit (unused: the comparison is
 * horizontal only, so altM is left null).
 *
 * Positions are returned to the caller for an in-memory comparison and never
 * stored (CLAUDE.md: never persist provider positions).
 */
import { normalizeRegistration, type AdsbProvider, type TrackPoint } from '@airspace/core';

export const FR24_BASE_URL = 'https://fr24api.flightradar24.com';

type Fetch = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string>;
}>;

export class Fr24Error extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** FR24 takes UTC times without a zone suffix, e.g. 2026-11-28T14:05:00. */
export function fr24Time(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19);
}

/**
 * Plan limits (fr24api.flightradar24.com/docs/credit-overview, read 2026-12-17):
 * Explorer 10 requests a minute and 30 days of history, Essential 30 and 2 years,
 * Advanced 90 and everything. Defaults are Explorer's; FR24_RATE_PER_MIN and
 * FR24_HISTORY_DAYS raise them after an upgrade.
 */
export interface Fr24Options {
  ratePerMin?: number;
  historyDays?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export class Fr24Provider implements AdsbProvider {
  readonly name = 'flightradar24';
  readonly historyDays: number;
  private readonly gapMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private nextAt = 0;
  constructor(
    private readonly token: string,
    private readonly fetchFn: Fetch = globalThis.fetch as unknown as Fetch,
    private readonly baseUrl = FR24_BASE_URL,
    options: Fr24Options = {},
  ) {
    if (!token) throw new Error('FR24_API_TOKEN is empty');
    this.historyDays = options.historyDays ?? 30;
    this.gapMs = Math.ceil(60_000 / (options.ratePerMin ?? 10));
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = options.now ?? Date.now;
  }

  /** Spaces requests out to stay under the plan's per-minute limit (a 429 would cost an hour's retry). */
  private async throttle() {
    const wait = this.nextAt - this.now();
    if (wait > 0) await this.sleep(wait);
    this.nextAt = Math.max(this.now(), this.nextAt) + this.gapMs;
  }

  private async get(path: string, params: Record<string, string>): Promise<unknown> {
    await this.throttle();
    const url = `${this.baseUrl}${path}?${new URLSearchParams(params)}`;
    const res = await this.fetchFn(url, {
      headers: { Authorization: `Bearer ${this.token}`, 'Accept-Version': 'v1', Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      // Never echo the token; the body may explain a 402 (credits) or 429 (rate limit).
      const body = (await res.text().catch(() => '')).slice(0, 200);
      throw new Fr24Error(res.status, `Flightradar24 answered ${res.status}${body ? `: ${body}` : ''}`);
    }
    return res.json();
  }

  async fetchTrack(registration: string, fromMs: number, toMs: number): Promise<TrackPoint[] | null> {
    // FR24 lists registrations as painted, with the hyphen: C-GABC, N12345.
    const reg = normalizeRegistration(registration.trim());
    const summary = (await this.get('/api/flight-summary/light', {
      registrations: reg,
      flight_datetime_from: fr24Time(fromMs),
      flight_datetime_to: fr24Time(toMs),
    })) as { data?: { fr24_id?: string }[] };
    const ids = [...new Set((summary.data ?? []).map((f) => f.fr24_id).filter((id): id is string => !!id))];
    if (ids.length === 0) return null;

    const points: TrackPoint[] = [];
    for (const id of ids.slice(0, 5)) {
      const tracks = (await this.get('/api/flight-tracks', { flight_id: id })) as
        { tracks?: { timestamp?: string; lat?: number; lon?: number }[] }[] | { data?: { tracks?: { timestamp?: string; lat?: number; lon?: number }[] }[] };
      const list = Array.isArray(tracks) ? tracks : tracks.data ?? [];
      for (const flight of list) for (const p of flight.tracks ?? []) {
        const t = p.timestamp ? Date.parse(p.timestamp.endsWith('Z') || /[+-]\d\d:?\d\d$/.test(p.timestamp) ? p.timestamp : `${p.timestamp}Z`) : NaN;
        if (Number.isFinite(t) && typeof p.lat === 'number' && typeof p.lon === 'number' && t >= fromMs && t <= toMs) {
          points.push({ lat: p.lat, lon: p.lon, altM: null, t });
        }
      }
    }
    points.sort((a, b) => a.t - b.t);
    return points.length ? points : null;
  }

  /**
   * Is the token good? One airport lookup (1 credit). Throws Fr24Error on a
   * bad token (401) or a lapsed subscription (402/403).
   */
  async checkToken(): Promise<void> {
    await this.get('/api/static/airports/CYBW/light', {});
  }
}

function positive(v: string | undefined): number | undefined {
  const n = Number(v?.trim());
  return v?.trim() && Number.isFinite(n) && n > 0 ? n : undefined;
}

/** The worker's provider from the environment: FR24 when FR24_API_TOKEN is set, otherwise none. */
export function adsbFromEnv(env: Record<string, string | undefined> = process.env): AdsbProvider | undefined {
  const token = env.FR24_API_TOKEN?.trim();
  return token
    ? new Fr24Provider(token, undefined, FR24_BASE_URL, { ratePerMin: positive(env.FR24_RATE_PER_MIN), historyDays: positive(env.FR24_HISTORY_DAYS) })
    : undefined;
}
