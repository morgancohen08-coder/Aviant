/**
 * Synthetic track generator for tests and the debug map. Not real flights:
 * these approximate what a phone or EFB logs, with GPS noise and jitter.
 */
import { distanceKm, interpolate, KM_PER_NM } from '../../packages/core/src/geo.ts';
import type { TrackPoint } from '../../packages/core/src/types.ts';

export interface Leg {
  to: { lat: number; lon: number };
  /** Altitude in feet MSL at the end of the leg (linear change along the leg). */
  altFt: number;
  speedKt: number;
  /** If set, stay at `to` for this many seconds instead of travelling. */
  holdSec?: number;
}

export interface SimOptions {
  start: { lat: number; lon: number; altFt: number };
  startTime: string; // ISO
  legs: Leg[];
  intervalSec?: number;
  /** Horizontal GPS noise, metres (1 sigma). */
  noiseM?: number;
  altNoiseM?: number;
  /** Chance that a fix is missing (logger hiccup). */
  dropChance?: number;
  seed?: number;
}

const FT = 0.3048;

export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulate(o: SimOptions): TrackPoint[] {
  const rnd = mulberry32(o.seed ?? 1);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const dt = o.intervalSec ?? 1;
  const noise = o.noiseM ?? 4;
  const altNoise = o.altNoiseM ?? 3;
  const out: TrackPoint[] = [];
  let t = Date.parse(o.startTime);
  let pos = { lat: o.start.lat, lon: o.start.lon };
  let alt = o.start.altFt;
  const emit = (p: { lat: number; lon: number }, altFt: number) => {
    if (rnd() < (o.dropChance ?? 0.002)) return;
    const dLat = (gauss() * noise) / 111_320;
    const dLon = (gauss() * noise) / (111_320 * Math.cos((p.lat * Math.PI) / 180));
    out.push({ lat: p.lat + dLat, lon: p.lon + dLon, altM: altFt * FT + gauss() * altNoise, t });
  };
  emit(pos, alt);
  for (const leg of o.legs) {
    if (leg.holdSec) {
      for (let s = 0; s < leg.holdSec / dt; s++) { t += dt * 1000; emit(pos, alt); }
      continue;
    }
    const km = distanceKm(pos, leg.to);
    const sec = km === 0 ? 0 : (km / (leg.speedKt * KM_PER_NM)) * 3600;
    const steps = Math.max(1, Math.round(sec / dt));
    const from = pos, fromAlt = alt;
    for (let s = 1; s <= steps; s++) {
      t += dt * 1000;
      const f = s / steps;
      emit(interpolate(from, leg.to, f), fromAlt + (leg.altFt - fromAlt) * f);
    }
    pos = leg.to;
    alt = leg.altFt;
  }
  return out;
}

/** Hold position (e.g. run-up) for a number of seconds. */
export const hold = (at: { lat: number; lon: number }, altFt: number, sec: number): Leg => ({ to: at, altFt, speedKt: 0, holdSec: sec });

export function toGpx(points: TrackPoint[], name: string): string {
  const pts = points
    .map((p) => `      <trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${p.altM === null ? '' : `<ele>${p.altM.toFixed(1)}</ele>`}<time>${new Date(p.t).toISOString()}</time></trkpt>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="airspace-synthetic" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${name}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}

/**
 * KML using the gx:Track extension. ForeFlight's KML export is reported to use
 * gx:Track, but this layout is a guess until we see a real ForeFlight file.
 */
export function toKmlGxTrack(points: TrackPoint[], name: string): string {
  const whens = points.map((p) => `        <when>${new Date(p.t).toISOString()}</when>`).join('\n');
  const coords = points.map((p) => `        <gx:coord>${p.lon.toFixed(7)} ${p.lat.toFixed(7)} ${(p.altM ?? 0).toFixed(1)}</gx:coord>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Document>
    <name>${name}</name>
    <Placemark>
      <name>${name}</name>
      <gx:Track>
        <altitudeMode>absolute</altitudeMode>
${whens}
${coords}
      </gx:Track>
    </Placemark>
  </Document>
</kml>
`;
}

/**
 * The layout of a ForeFlight track-log KML, as seen in published exports:
 * start/end Point placemarks (altitude -100000 when unknown), a gx:Track with
 * extrude, altitudeMode and gx:interpolate, timestamps with nanosecond
 * fractions, per-point accuracy arrays in ExtendedData, and a Source note.
 * Only the layout is copied; the points are our own simulated flight.
 */
export function toForeFlightKml(points: TrackPoint[], name: string): string {
  const nanos = (t: number, i: number) => new Date(t).toISOString().replace(/\.(\d{3})Z$/, (_, ms) => `.${ms}${String(100000 + ((i * 7919) % 900000)).slice(0, 6)}Z`);
  const whens = points.map((p, i) => `                <when>${nanos(p.t, i)}</when>`).join('\n');
  const coords = points.map((p) => `                <gx:coord>${p.lon.toFixed(6)} ${p.lat.toFixed(6)} ${(p.altM ?? 0).toFixed(1)}</gx:coord>`).join('\n');
  const acc = points.map((_, i) => `                        <gx:value>${(3 + (i % 5)).toFixed(1)}</gx:value>`).join('\n');
  const first = points[0]!, last = points[points.length - 1]!;
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
    <Document>
        <name>${name}</name>
        <Schema id="trackSchema">
            <gx:SimpleArrayField name="acc_horiz" type="float"><displayName>Horizontal Accuracy</displayName></gx:SimpleArrayField>
        </Schema>
        <Placemark>
            <name>Start</name>
            <Point>
                <coordinates>${first.lon.toFixed(6)},${first.lat.toFixed(6)},-100000.0</coordinates>
            </Point>
        </Placemark>
        <Placemark>
            <name>${name}</name>
            <gx:Track>
                <extrude>1</extrude>
                <altitudeMode>absolute</altitudeMode>
                <gx:interpolate>1</gx:interpolate>
${whens}
${coords}
                <ExtendedData>
                    <SchemaData schemaUrl="#trackSchema">
                        <gx:SimpleArrayData name="acc_horiz">
${acc}
                        </gx:SimpleArrayData>
                    </SchemaData>
                </ExtendedData>
            </gx:Track>
        </Placemark>
        <Placemark>
            <name>End</name>
            <Point>
                <coordinates>${last.lon.toFixed(6)},${last.lat.toFixed(6)},${(last.altM ?? 0).toFixed(1)}</coordinates>
            </Point>
        </Placemark>
        <ExtendedData>
            <Data name="source">
                <displayName>Source</displayName>
                <value>ForeFlight Web</value>
            </Data>
        </ExtendedData>
    </Document>
</kml>
`;
}
