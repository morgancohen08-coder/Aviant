/**
 * Writes realistic test flights around Calgary to samples/test-flights/.
 * Run: npm run test-flights
 *
 * Generated, not recorded: for trying a fresh cloud setup end to end (upload,
 * score, reveal, airports). All in December 2026 (Zulu), in daylight, one
 * light aircraft at trainer speeds, each day under the 4-hour taper. Upload
 * them in any order to one account; a few are two legs with a full stop.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackPoint } from '../packages/core/src/types.ts';
import { departure, landing, off } from './lib/airfield.ts';
import { hold, simulate, toForeFlightKml, toGpx, type Leg } from './lib/simulate.ts';

const OUT = join(import.meta.dirname, '..', 'samples', 'test-flights');
mkdirSync(OUT, { recursive: true });

type Apt = { lat: number; lon: number; elevFt: number };
// Positions and elevations from OurAirports (public domain).
export const AIRPORTS = {
  CYBW: { lat: 51.103982, lon: -114.369378, elevFt: 3940 }, // Springbank
  CEA3: { lat: 51.711899, lon: -114.107002, elevFt: 3360 }, // Olds-Didsbury
  CYQF: { lat: 52.182201, lon: -113.893997, elevFt: 2968 }, // Red Deer
  CYRM: { lat: 52.429699, lon: -114.903999, elevFt: 3244 }, // Rocky Mountain House
  CYQL: { lat: 49.630299, lon: -112.800003, elevFt: 3048 }, // Lethbridge
  CZPC: { lat: 49.520429, lon: -113.997002, elevFt: 3903 }, // Pincher Creek
  CYXH: { lat: 50.018902, lon: -110.721001, elevFt: 2352 }, // Medicine Hat
  CYKY: { lat: 51.517502, lon: -109.181000, elevFt: 2277 }, // Kindersley
  CYXC: { lat: 49.610802, lon: -115.781998, elevFt: 3082 }, // Cranbrook
  CEX3: { lat: 52.965000, lon: -113.411003, elevFt: 2509 }, // Wetaskiwin
} satisfies Record<string, Apt>;
const A = AIRPORTS;

const at = (lat: number, lon: number) => ({ lat, lon });
/** Climb out after the take-off roll, to 1,500 ft above the field. */
const climbOut = (apt: Apt): Leg => ({ to: off(apt, 1.2, 5), altFt: apt.elevFt + 1500, speedKt: 78 });
/** Join the circuit from wherever the route ends: 1,500 ft above the field, about 10 km out. */
const join_ = (apt: Apt, northKm: number, eastKm: number): Leg => ({ to: off(apt, northKm, eastKm), altFt: apt.elevFt + 1500, speedKt: 100 });
/** A full stop, a break on the apron, then taxi out again. */
function turnaround(apt: Apt, minutes: number): { legs: Leg[]; dep: ReturnType<typeof departure> } {
  const dep = departure(apt);
  return { legs: [...landing(apt), hold(off(apt, 0.35, 0.6), apt.elevFt, minutes * 60), { to: dep.start, altFt: apt.elevFt, speedKt: 8 }], dep };
}

interface Flight { file: string; name: string; start: string; from: Apt; legs: (dep: Leg[]) => Leg[]; seed: number; kml?: boolean }

const flights: Flight[] = [
  {
    file: '01-cybw-local-cochrane', name: 'CYBW local, airwork west of Cochrane', start: '2026-12-01T17:10:00Z', from: A.CYBW, seed: 101,
    legs: (dep) => [
      ...dep, climbOut(A.CYBW),
      { to: at(51.2, -114.5), altFt: 6500, speedKt: 95 },
      { to: at(51.3, -114.62), altFt: 7500, speedKt: 100 },
      // Steep turns and slow flight over the practice area.
      { to: at(51.33, -114.7), altFt: 7500, speedKt: 105 },
      { to: at(51.3, -114.75), altFt: 7500, speedKt: 98 },
      { to: at(51.27, -114.7), altFt: 7500, speedKt: 102 },
      { to: at(51.3, -114.64), altFt: 7500, speedKt: 60 },
      { to: at(51.36, -114.58), altFt: 7400, speedKt: 58 },
      { to: at(51.34, -114.45), altFt: 7000, speedKt: 105 },
      { to: at(51.25, -114.38), altFt: 6000, speedKt: 110 },
      join_(A.CYBW, 9, -10), ...landing(A.CYBW),
    ],
  },
  {
    file: '02-cybw-cea3-cybw', name: 'CYBW - Olds-Didsbury - CYBW', start: '2026-12-02T18:00:00Z', from: A.CYBW, seed: 102,
    legs: (dep) => {
      const stop = turnaround(A.CEA3, 35);
      return [
        ...dep, climbOut(A.CYBW),
        { to: at(51.28, -114.3), altFt: 6500, speedKt: 100 },
        { to: at(51.5, -114.2), altFt: 6500, speedKt: 108 },
        join_(A.CEA3, 8, -10), ...stop.legs, ...stop.dep.legs, climbOut(A.CEA3),
        { to: at(51.55, -114.35), altFt: 6500, speedKt: 104 },
        { to: at(51.3, -114.45), altFt: 6500, speedKt: 110 },
        join_(A.CYBW, 9, -10), ...landing(A.CYBW),
      ];
    },
  },
  {
    file: '03-cybw-local-south-loop', name: 'CYBW local, Elbow Springs, Longview and Okotoks', start: '2026-12-03T19:20:00Z', from: A.CYBW, seed: 103, kml: true,
    legs: (dep) => [
      ...dep, climbOut(A.CYBW),
      { to: at(50.97, -114.55), altFt: 7500, speedKt: 100 },
      { to: at(50.86, -114.62), altFt: 7500, speedKt: 104 },
      { to: at(50.65, -114.42), altFt: 7500, speedKt: 110 },
      { to: at(50.55, -114.28), altFt: 7500, speedKt: 107 },
      { to: at(50.6, -114.05), altFt: 6500, speedKt: 112 },
      { to: at(50.66, -113.85), altFt: 6500, speedKt: 109 },
      { to: at(50.86, -114.1), altFt: 6500, speedKt: 105 },
      { to: at(50.98, -114.3), altFt: 6000, speedKt: 100 },
      join_(A.CYBW, 9, -10), ...landing(A.CYBW),
    ],
  },
  {
    file: '04-cybw-cyqf', name: 'CYBW - Red Deer', start: '2026-12-04T16:40:00Z', from: A.CYBW, seed: 104,
    legs: (dep) => [
      ...dep, climbOut(A.CYBW),
      { to: at(51.3, -114.3), altFt: 7500, speedKt: 98 },
      { to: at(51.75, -114.15), altFt: 7500, speedKt: 112 },
      { to: at(52.0, -114.05), altFt: 7500, speedKt: 115 },
      join_(A.CYQF, 8, -10), ...landing(A.CYQF),
    ],
  },
  {
    file: '05-cyqf-cyrm-cybw', name: 'Red Deer - Rocky Mountain House - CYBW', start: '2026-12-04T19:30:00Z', from: A.CYQF, seed: 105,
    legs: (dep) => {
      const stop = turnaround(A.CYRM, 25);
      return [
        ...dep, climbOut(A.CYQF),
        { to: at(52.3, -114.3), altFt: 6500, speedKt: 104 },
        join_(A.CYRM, 8, -10), ...stop.legs, ...stop.dep.legs, climbOut(A.CYRM),
        { to: at(52.1, -114.8), altFt: 7500, speedKt: 106 },
        { to: at(51.75, -114.65), altFt: 7500, speedKt: 112 },
        { to: at(51.35, -114.5), altFt: 7500, speedKt: 109 },
        join_(A.CYBW, 9, -10), ...landing(A.CYBW),
      ];
    },
  },
  {
    file: '06-cybw-local-drumheller', name: 'CYBW sightseeing loop over Drumheller', start: '2026-12-06T18:15:00Z', from: A.CYBW, seed: 106,
    legs: (dep) => [
      ...dep, climbOut(A.CYBW),
      { to: at(51.32, -114.15), altFt: 6500, speedKt: 102 },
      { to: at(51.42, -113.6), altFt: 6500, speedKt: 110 },
      { to: at(51.48, -112.95), altFt: 5500, speedKt: 114 },
      { to: at(51.47, -112.68), altFt: 5000, speedKt: 95 },
      { to: at(51.42, -112.72), altFt: 5000, speedKt: 92 },
      { to: at(51.2, -113.1), altFt: 6500, speedKt: 105 },
      { to: at(51.05, -113.5), altFt: 6500, speedKt: 101 },
      { to: at(50.92, -114.0), altFt: 6500, speedKt: 104 },
      join_(A.CYBW, -6, -8), ...landing(A.CYBW),
    ],
  },
  {
    file: '07-cybw-cyql', name: 'CYBW - Lethbridge via Claresholm', start: '2026-12-08T16:30:00Z', from: A.CYBW, seed: 107,
    legs: (dep) => [
      ...dep, climbOut(A.CYBW),
      { to: at(50.85, -114.15), altFt: 7500, speedKt: 105 },
      { to: at(50.4, -113.75), altFt: 7500, speedKt: 116 },
      { to: at(50.03, -113.58), altFt: 7500, speedKt: 118 },
      { to: at(49.8, -113.1), altFt: 6500, speedKt: 113 },
      join_(A.CYQL, 8, -10), ...landing(A.CYQL),
    ],
  },
  {
    file: '08-cyql-czpc-cybw', name: 'Lethbridge - Pincher Creek - CYBW', start: '2026-12-08T19:00:00Z', from: A.CYQL, seed: 108, kml: true,
    legs: (dep) => {
      const stop = turnaround(A.CZPC, 30);
      return [
        ...dep, climbOut(A.CYQL),
        { to: at(49.6, -113.4), altFt: 6500, speedKt: 100 },
        join_(A.CZPC, 8, -10), ...stop.legs, ...stop.dep.legs, climbOut(A.CZPC),
        { to: at(49.8, -114.1), altFt: 8500, speedKt: 98 },
        { to: at(50.2, -114.25), altFt: 8500, speedKt: 104 },
        { to: at(50.6, -114.35), altFt: 8500, speedKt: 101 },
        { to: at(50.9, -114.45), altFt: 7500, speedKt: 108 },
        join_(A.CYBW, -7, -9), ...landing(A.CYBW),
      ];
    },
  },
  {
    file: '09-cybw-cyxh', name: 'CYBW - Medicine Hat via Bassano and Brooks', start: '2026-12-10T17:00:00Z', from: A.CYBW, seed: 109,
    legs: (dep) => [
      ...dep, climbOut(A.CYBW),
      { to: at(50.95, -113.7), altFt: 7500, speedKt: 112 },
      { to: at(50.8, -112.5), altFt: 7500, speedKt: 121 },
      { to: at(50.58, -111.9), altFt: 7500, speedKt: 118 },
      { to: at(50.2, -111.15), altFt: 6500, speedKt: 120 },
      join_(A.CYXH, 8, -10), ...landing(A.CYXH),
    ],
  },
  {
    file: '10-cyxh-cyky-cybw', name: 'Medicine Hat - Kindersley - CYBW', start: '2026-12-11T16:20:00Z', from: A.CYXH, seed: 110,
    legs: (dep) => {
      const stop = turnaround(A.CYKY, 40);
      return [
        ...dep, climbOut(A.CYXH),
        { to: at(50.6, -110.1), altFt: 5500, speedKt: 112 },
        { to: at(51.2, -109.5), altFt: 5500, speedKt: 116 },
        join_(A.CYKY, 8, -10), ...stop.legs, ...stop.dep.legs, climbOut(A.CYKY),
        { to: at(51.55, -110.0), altFt: 8500, speedKt: 98 },
        { to: at(51.4, -111.3), altFt: 8500, speedKt: 95 },
        { to: at(51.3, -112.6), altFt: 8500, speedKt: 97 },
        { to: at(51.2, -113.6), altFt: 8500, speedKt: 99 },
        { to: at(51.2, -114.05), altFt: 7500, speedKt: 104 },
        join_(A.CYBW, 9, -10), ...landing(A.CYBW),
      ];
    },
  },
  {
    file: '11-cybw-cyxc', name: 'CYBW - Cranbrook through the Crowsnest Pass', start: '2026-12-12T17:30:00Z', from: A.CYBW, seed: 111,
    legs: (dep) => [
      ...dep, climbOut(A.CYBW),
      { to: at(50.8, -114.25), altFt: 8500, speedKt: 96 },
      { to: at(50.3, -114.2), altFt: 10500, speedKt: 104 },
      { to: at(49.75, -114.15), altFt: 10500, speedKt: 112 },
      { to: at(49.63, -114.65), altFt: 10500, speedKt: 101 },
      { to: at(49.73, -114.88), altFt: 10500, speedKt: 99 },
      { to: at(49.5, -115.06), altFt: 10500, speedKt: 103 },
      { to: at(49.45, -115.4), altFt: 8500, speedKt: 110 },
      join_(A.CYXC, -8, 10), ...landing(A.CYXC),
    ],
  },
  {
    file: '12-cybw-cex3', name: 'CYBW - Wetaskiwin', start: '2026-12-13T17:45:00Z', from: A.CYBW, seed: 112,
    legs: (dep) => [
      ...dep, climbOut(A.CYBW),
      { to: at(51.35, -114.25), altFt: 7500, speedKt: 103 },
      { to: at(51.9, -114.3), altFt: 7500, speedKt: 112 },
      // West of the Red Deer zone, then north past Lacombe.
      { to: at(52.3, -114.15), altFt: 7500, speedKt: 114 },
      { to: at(52.6, -113.75), altFt: 6500, speedKt: 111 },
      join_(A.CEX3, -8, -10), ...landing(A.CEX3),
    ],
  },
];

export function buildFlights(): { file: string; name: string; body: string; points: TrackPoint[] }[] {
  return flights.map((f) => {
    const dep = departure(f.from);
    const points = simulate({ start: dep.start, startTime: f.start, legs: f.legs(dep.legs), intervalSec: 2, seed: f.seed });
    const file = `${f.file}.${f.kml ? 'kml' : 'gpx'}`;
    return { file, name: f.name, points, body: f.kml ? toForeFlightKml(points, f.name) : toGpx(points, f.name) };
  });
}

if (process.argv[1]?.endsWith('make-test-flights.ts')) {
  for (const f of buildFlights()) {
    writeFileSync(join(OUT, f.file), f.body);
    const h = (f.points[f.points.length - 1]!.t - f.points[0]!.t) / 3_600_000;
    console.log(`${f.file}  ${h.toFixed(1)} h  ${f.name}`);
  }
}
