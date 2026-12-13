import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { gameConfig } from '../config.ts';
import { TrackError, type ParsedTrack, type TrackPoint } from '../types.ts';

const ARRAY_TAGS = new Set([
  'trk', 'trkseg', 'trkpt', 'rte', 'rtept', 'wpt',
  'Document', 'Folder', 'Placemark', 'Track', 'MultiTrack', 'LineString', 'MultiGeometry', 'when', 'coord',
]);

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false, // keep timestamps and coordinates as strings
  trimValues: true,
  isArray: (name) => ARRAY_TAGS.has(name),
});

type Node = Record<string, unknown>;
const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const text = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' || typeof v === 'number') return String(v).trim();
  if (typeof v === 'object' && '#text' in (v as Node)) return String((v as Node)['#text']).trim();
  return null;
};

/**
 * A track timestamp in ms. GPX and KML times are UTC; a time written without a
 * zone ("2026-11-21T16:30:00") is read as UTC too, never as the server's or
 * phone's local time. A space instead of the "T" is accepted.
 */
export function parseTime(s: string | null): number {
  if (!s) return NaN;
  let v = s.trim().replace(/^(\d{4}-\d\d-\d\d) (\d)/, '$1T$2');
  if (/T\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(v)) v += 'Z';
  return Date.parse(v);
}

/** A usable position: inside the world's bounds and not the 0,0 a GPS reports before it has a fix. */
const goodPosition = (lat: number, lon: number) =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
/** Altitude in metres, or null when missing or not a number. */
const altitude = (v: string | number | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > -1000 ? n : null;
};

/** Parse a GPX or KML track file. Throws TrackError with a pilot-readable message. */
export function parseTrackFile(input: string | Uint8Array): ParsedTrack {
  const size = typeof input === 'string' ? new TextEncoder().encode(input).byteLength : input.byteLength;
  if (size === 0) throw new TrackError('FILE_EMPTY', 'The file is empty.');
  if (size > gameConfig.upload.maxFileBytes) {
    throw new TrackError('FILE_TOO_LARGE', `The file is over ${gameConfig.upload.maxFileBytes / 1024 / 1024} MB.`);
  }
  const head = typeof input === 'string' ? null : input.subarray(0, 4);
  if (head && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
    throw new TrackError('ZIPPED_FILE', 'This file is compressed (a KMZ or ZIP). Export the flight as GPX or KML instead, or unzip it first.');
  }
  let src = typeof input === 'string' ? input : new TextDecoder('utf-8').decode(input);
  src = src.replace(/^﻿/, '');
  if (!src.trim()) throw new TrackError('FILE_EMPTY', 'The file is empty.');

  const root = src.slice(0, 2000).match(/<\s*(?:[\w-]+:)?(gpx|kml)[\s>]/i)?.[1]?.toLowerCase();
  if (!root) {
    const first = src.trimStart().slice(0, 500);
    if (/^A\w{3}/.test(first) && /^HF/m.test(first)) {
      throw new TrackError('UNSUPPORTED_FORMAT', 'IGC files from gliding loggers aren’t supported yet. Export the flight as GPX or KML.');
    }
    if (/^[^\n]*,[^\n]*\n/.test(first) && /lat/i.test(first.split('\n')[0]!)) {
      throw new TrackError('UNSUPPORTED_FORMAT', 'CSV track logs aren’t supported yet. Export the same flight as GPX or KML.');
    }
    throw new TrackError('UNKNOWN_FORMAT', 'This isn’t a GPX or KML file. Export your flight as GPX or KML and try again.');
  }
  const valid = XMLValidator.validate(src);
  if (valid !== true) {
    throw new TrackError('MALFORMED_XML', 'The file is damaged or incomplete. Try exporting it again.');
  }
  const doc = xml.parse(src) as Node;
  return root === 'gpx' ? parseGpx(doc) : parseKml(doc);
}

function parseGpx(doc: Node): ParsedTrack {
  const gpx = (doc.gpx ?? {}) as Node;
  const trks = asArray(gpx.trk as Node[] | undefined);
  const points: TrackPoint[] = [];
  let missingTime = 0;
  let total = 0;
  for (const trk of trks) {
    for (const seg of asArray(trk.trkseg as Node[] | undefined)) {
      for (const p of asArray(seg.trkpt as Node[] | undefined)) {
        total++;
        const lat = Number(p['@_lat']);
        const lon = Number(p['@_lon']);
        const t = parseTime(text(p.time));
        if (!goodPosition(lat, lon)) continue;
        if (!Number.isFinite(t)) { missingTime++; continue; }
        points.push({ lat, lon, altM: altitude(text(p.ele)), t });
      }
    }
  }
  if (total === 0) {
    if (asArray(gpx.rte as Node[] | undefined).length || asArray(gpx.wpt as Node[] | undefined).length) {
      throw new TrackError('ROUTE_NOT_TRACK', 'This file has a planned route or waypoints, not a recorded flight. Export the track log instead.');
    }
    throw new TrackError('NO_TRACK', 'No flight track was found in this file.');
  }
  if (missingTime > total / 2) {
    throw new TrackError('NO_TIMESTAMPS', 'The track has no times, so we can’t tell when or how fast it was flown. Export the recorded track log, not a route.');
  }
  const name = text((trks[0] as Node | undefined)?.name) ?? text((gpx.metadata as Node | undefined)?.name);
  return { format: 'gpx', name, points };
}

function parseKml(doc: Node): ParsedTrack {
  const tracks: Node[] = [];
  const lines: Node[] = [];
  // Some exporters write one Placemark per fix: a Point with a TimeStamp.
  const stamped: { when: string | null; coords: string | null }[] = [];
  let name: string | null = null;
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const n = node as Node;
    for (const [key, value] of Object.entries(n)) {
      if (key === 'Track') tracks.push(...asArray(value as Node[]));
      else if (key === 'LineString') lines.push(...asArray(value as Node[]));
      else if (key === 'Placemark') {
        const pms = asArray(value as Node[]);
        if (name === null) name = text((pms[0] as Node | undefined)?.name);
        for (const pm of pms) {
          const ts = pm?.TimeStamp as Node | undefined, pt = pm?.Point as Node | undefined;
          if (ts && pt) stamped.push({ when: text(asArray(ts.when as unknown[])[0]), coords: text(pt.coordinates) });
        }
      }
      if (typeof value === 'object') walk(value);
    }
  };
  walk(doc.kml);

  const points: TrackPoint[] = [];
  for (const trk of tracks) {
    const whens = asArray(trk.when as unknown[]).map(text);
    const coords = asArray(trk.coord as unknown[]).map(text);
    const n = Math.min(whens.length, coords.length);
    for (let i = 0; i < n; i++) {
      const t = parseTime(whens[i] ?? null);
      // "lon lat alt" by the standard; some tools separate with commas.
      const [lon, lat, alt] = (coords[i] ?? '').split(/[\s,]+/).map(Number);
      if (!Number.isFinite(t) || !goodPosition(lat!, lon!)) continue;
      points.push({ lat: lat!, lon: lon!, altM: altitude(alt), t });
    }
  }
  if (points.length === 0) {
    for (const s of stamped) {
      const t = parseTime(s.when);
      const [lon, lat, alt] = (s.coords ?? '').split(/[\s,]+/).map(Number);
      if (Number.isFinite(t) && goodPosition(lat!, lon!)) points.push({ lat: lat!, lon: lon!, altM: altitude(alt), t });
    }
  }
  if (points.length === 0) {
    if (lines.length) {
      throw new TrackError('NO_TIMESTAMPS', 'This KML has a line but no times, so we can’t tell when or how fast it was flown. Export the full track log.');
    }
    throw new TrackError('NO_TRACK', 'No flight track was found in this file.');
  }
  return { format: 'kml', name, points };
}

/**
 * Content-Type to store an uploaded track file under, from its name. Browsers
 * often report no type at all for .gpx and .kml (Safari, Firefox, Windows),
 * and storage rejects an empty Content-Type, so never pass the browser's
 * value through. The server reads the file itself; this is only a label.
 */
export function trackContentType(fileName: string): string {
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext === 'gpx') return 'application/gpx+xml';
  if (ext === 'kml') return 'application/vnd.google-earth.kml+xml';
  return 'application/octet-stream';
}
