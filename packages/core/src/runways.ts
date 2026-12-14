import type { Airport } from './airports.ts';
import { parseCsvObjects } from './csv.ts';
import { distanceKm, FT_PER_M } from './geo.ts';
import { gameConfig } from './config.ts';
import { nearAnyRegion } from './regions.ts';

/**
 * Runways for the map's cartoon airport diagrams, from the OurAirports
 * runways.csv (public domain, https://ourairports.com/data/). Only the runway
 * strips: no taxiways, aprons or helipads. Water lanes and closed runways are
 * left out.
 */
export type RunwaySurface = 'paved' | 'grass' | 'gravel';

export interface Runway {
  airport: string;
  surface: RunwaySurface;
  /** Ends [lon, lat]. */
  ends: [[number, number], [number, number]];
  /** Drawn width factor: 1 for a 100 ft runway, between 0.7 and 1.5. */
  w: number;
  /** Runway names at each end, as painted ("16", "34"; either may be empty). */
  idents: [string, string];
  /** True when the ends were worked out from the airport point, heading and length (no surveyed ends). */
  approx: boolean;
}

/** OurAirports surface codes are free text ("ASP", "Turf", "TURF-G", "Grass/Gravel"…): paved if any paving is named, else grass if grass is, else gravel. Null means a water lane: not drawn. Unknown surfaces draw as gravel. */
export function runwaySurface(raw: string): RunwaySurface | null {
  const s = raw.toUpperCase();
  if (/WAT/.test(s)) return null;
  if (/ASP|CON|PEM|BIT|PAV|TAR|CEM|HARD|SEAL/.test(s)) return 'paved';
  if (/TURF|GRS|GRASS|GRE/.test(s)) return 'grass';
  return 'gravel';
}

const DIRS: Record<string, number> = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315, NNE: 22.5, ENE: 67.5, ESE: 112.5, SSE: 157.5, SSW: 202.5, WSW: 247.5, WNW: 292.5, NNW: 337.5 };

/** Magnetic heading from a runway end's name ("16", "09L", "NW"), or null. */
export function identHeading(ident: string): number | null {
  const m = /^(\d{1,2})[LRC]?$/.exec(ident.trim().toUpperCase());
  if (m) { const n = Number(m[1]); return n >= 1 && n <= 36 ? (n * 10) % 360 : null; }
  return DIRS[ident.trim().toUpperCase()] ?? null;
}

const R_KM = 6371;
/** The point `km` away from `p` on bearing `deg` (true). */
function offset(p: { lat: number; lon: number }, deg: number, km: number): [number, number] {
  const br = (deg * Math.PI) / 180, d = km / R_KM;
  const la1 = (p.lat * Math.PI) / 180, lo1 = (p.lon * Math.PI) / 180;
  const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(br));
  const lo2 = lo1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
  return [(lo2 * 180) / Math.PI, (la2 * 180) / Math.PI];
}

const round = (v: number) => Math.round(v * 1e5) / 1e5;
const num = (v: string | undefined) => (v === undefined || v === '' ? NaN : Number(v));
const wrap = (d: number) => ((d % 360) + 540) % 360 - 180;

/**
 * Runways at the given airports. Surveyed ends are used as they are. Runways
 * with only a name ("16/34") are centred on the airport point, along the
 * name's magnetic heading turned to true by the median difference at the
 * nearest runways that have both (so no declination model is needed).
 */
export function parseRunways(csv: string, airports: Map<string, Airport>): Runway[] {
  type Raw = { a: Airport; surface: RunwaySurface; w: number; lengthFt: number; le: string; he: string; ends: [[number, number], [number, number]] | null; trueHdg: number | null };
  const raws: Raw[] = [];
  for (const r of parseCsvObjects(csv)) {
    const a = airports.get(r.airport_ident ?? '');
    if (!a || r.closed === '1') continue;
    const le = r.le_ident ?? '', he = r.he_ident ?? '';
    if (/^H\d*$/i.test(le)) continue; // helipad
    const surface = runwaySurface(r.surface ?? '');
    if (!surface) continue;
    const widthFt = num(r.width_ft);
    const w = Math.min(1.5, Math.max(0.7, Math.sqrt((Number.isFinite(widthFt) && widthFt > 0 ? widthFt : 60) / 100)));
    const lat1 = num(r.le_latitude_deg), lon1 = num(r.le_longitude_deg), lat2 = num(r.he_latitude_deg), lon2 = num(r.he_longitude_deg);
    const surveyed = [lat1, lon1, lat2, lon2].every(Number.isFinite) && distanceKm({ lat: lat1, lon: lon1 }, { lat: lat2, lon: lon2 }) > 0.05;
    const t1 = num(r.le_heading_degT), t2 = num(r.he_heading_degT);
    const trueHdg = Number.isFinite(t1) ? t1 : Number.isFinite(t2) ? (t2 + 180) % 360 : null;
    raws.push({
      a, surface, w, lengthFt: num(r.length_ft), le, he, trueHdg,
      ends: surveyed ? [[round(lon1), round(lat1)], [round(lon2), round(lat2)]] : null,
    });
  }
  // Magnetic-to-true differences where both are known.
  const known = raws.flatMap((x) => {
    const mag = identHeading(x.le) ?? (identHeading(x.he) !== null ? (identHeading(x.he)! + 180) % 360 : null);
    const t = x.trueHdg ?? (x.ends ? bearing(x.ends[0], x.ends[1]) : null);
    if (mag === null || t === null || !/^\d/.test(x.le)) return [];
    return [{ lat: x.a.lat, lon: x.a.lon, diff: wrap(t - mag) }];
  });
  const declination = (p: { lat: number; lon: number }) => {
    const near = known.map((k) => ({ d: distanceKm(p, k), diff: k.diff })).sort((x, y) => x.d - y.d).slice(0, 9).map((k) => k.diff).sort((x, y) => x - y);
    return near.length ? near[Math.floor(near.length / 2)]! : 0;
  };
  const out: Runway[] = [];
  for (const x of raws) {
    if (x.ends) { out.push({ airport: x.a.ident, surface: x.surface, ends: x.ends, w: round(x.w), idents: [x.le, x.he], approx: false }); continue; }
    let hdg = x.trueHdg;
    if (hdg === null) {
      const mag = identHeading(x.le) ?? (identHeading(x.he) !== null ? (identHeading(x.he)! + 180) % 360 : null);
      if (mag === null) continue;
      hdg = (mag + declination(x.a) + 360) % 360;
    }
    const km = ((Number.isFinite(x.lengthFt) && x.lengthFt > 0 ? x.lengthFt : 2000) / FT_PER_M) / 1000;
    const p1 = offset(x.a, hdg + 180, km / 2), p2 = offset(x.a, hdg, km / 2);
    out.push({ airport: x.a.ident, surface: x.surface, ends: [[round(p1[0]), round(p1[1])], [round(p2[0]), round(p2[1])]], w: round(x.w), idents: [x.le, x.he], approx: true });
  }
  return out;
}

/** Initial true bearing from a to b ([lon, lat]), degrees. */
function bearing(a: [number, number], b: [number, number]): number {
  const la1 = (a[1] * Math.PI) / 180, la2 = (b[1] * Math.PI) / 180, dl = ((b[0] - a[0]) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(la2), x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Where a runway's name sits: this share of the runway in from its end. */
const NUMBER_INSET = 0.1;

/**
 * The map's runway layer data, properties kept short: one line per runway
 * (`a` airport, `s` surface, `w` width factor), and a point just inside each
 * end carrying the name painted there (`n`, e.g. 17 at the end you land on
 * heading 170).
 */
export function runwaysGeoJSON(runways: Runway[]) {
  type F = { type: 'Feature'; properties: Record<string, string | number>; geometry: { type: 'LineString'; coordinates: [number, number][] } | { type: 'Point'; coordinates: [number, number] } };
  const features: F[] = [];
  for (const r of runways) {
    features.push({ type: 'Feature', properties: { a: r.airport, s: r.surface, w: r.w }, geometry: { type: 'LineString', coordinates: r.ends } });
    const [p, q] = r.ends;
    const along = (from: [number, number], to: [number, number]): [number, number] =>
      [round(from[0] + (to[0] - from[0]) * NUMBER_INSET), round(from[1] + (to[1] - from[1]) * NUMBER_INSET)];
    r.idents.forEach((n, i) => {
      if (!n.trim()) return;
      features.push({ type: 'Feature', properties: { s: r.surface, n: n.trim() },
        geometry: { type: 'Point', coordinates: i === 0 ? along(p, q) : along(q, p) } });
    });
  }
  return { type: 'FeatureCollection' as const, features };
}

/**
 * The shipped runway file, packed small enough for thousands of airports
 * across Canada and the US: one runway a line, `airport|surface|w|lon|lat|dlon|dlat|end1|end2`,
 * surface p, g or v (paved, grass, gravel), the far end as an offset in
 * 1/100,000 of a degree. The map builds features only for the runways in view.
 */
const SURF_CODE: Record<RunwaySurface, string> = { paved: 'p', grass: 'g', gravel: 'v' };
const SURF_NAME: Record<string, RunwaySurface> = { p: 'paved', g: 'grass', v: 'gravel' };
export function packRunways(runways: readonly Runway[]): string {
  return runways.map((r) => {
    const [[x1, y1], [x2, y2]] = r.ends;
    return [r.airport, SURF_CODE[r.surface], r.w, x1, y1, Math.round((x2 - x1) * 1e5), Math.round((y2 - y1) * 1e5), r.idents[0], r.idents[1]].join('|');
  }).join('\n');
}
export function unpackRunways(text: string): Runway[] {
  const out: Runway[] = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [a, sc, w, x, y, dx, dy, n1, n2] = line.split('|');
    const x1 = Number(x), y1 = Number(y);
    out.push({ airport: a!, surface: SURF_NAME[sc!] ?? 'gravel', w: Number(w), ends: [[x1, y1], [round(x1 + Number(dx) / 1e5), round(y1 + Number(dy) / 1e5)]], idents: [n1 ?? '', n2 ?? ''], approx: false });
  }
  return out;
}
/** Runways with an end inside a box [west, south, east, north]. */
export function runwaysInBox(runways: readonly Runway[], b: readonly [number, number, number, number]): Runway[] {
  const [w, s, e, n] = b;
  return runways.filter((r) => r.ends.some(([x, y]) => x >= w && x <= e && y >= s && y <= n));
}

/**
 * Airports whose runways the map draws: within the coverage circle
 * (`regions.reach`) or near any region, so the diagrams follow the map as it
 * grows to new areas.
 */
export function inMapCoverage(a: { lat: number; lon: number }, reach: { lat: number; lon: number; nm: number }, regions: readonly { lat: number; lon: number }[], marginKm = 40): boolean {
  if (distanceKm(a, reach) <= reach.nm * 1.852) return true;
  return regions === gameConfig.regions.areas ? nearAnyRegion(a, marginKm) : regions.some((r) => distanceKm(a, r) <= marginKm);
}
