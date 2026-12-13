/**
 * Writes synthetic sample tracks to samples/. Run: npm run samples
 * These are generated, not recorded. Real files from pilots go in samples/real/.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackPoint } from '../packages/core/src/types.ts';
import { circuit, departure, landing, off } from './lib/airfield.ts';
import { hold, simulate, toGpx, toKmlGxTrack, toForeFlightKml, type Leg } from './lib/simulate.ts';

const OUT = join(import.meta.dirname, '..', 'samples');
mkdirSync(OUT, { recursive: true });
const write = (name: string, body: string) => writeFileSync(join(OUT, name), body);

// Airport positions and elevations from OurAirports (public domain).
const CYBW = { lat: 51.103982, lon: -114.369378, elevFt: 3940 };
const CYQF = { lat: 52.182201, lon: -113.893997, elevFt: 2968 };
const CYYC = { lat: 51.118822, lon: -114.009933, elevFt: 3557 };
const CYVR = { lat: 49.193901, lon: -123.183998, elevFt: 14 };

// 1. Circuits at Springbank: four touch-and-goes, then a full stop.
const dep = departure(CYBW);
const circuits = simulate({
  start: dep.start,
  startTime: '2026-11-14T17:00:00Z',
  legs: [...dep.legs, ...circuit(CYBW), ...circuit(CYBW), ...circuit(CYBW), ...circuit(CYBW).slice(0, 5), { to: off(CYBW, 0, 0.3), altFt: CYBW.elevFt, speedKt: 55 }, { to: off(CYBW, 0.35, 0.6), altFt: CYBW.elevFt, speedKt: 12 }],
  seed: 11,
});
write('cybw-circuits.gpx', toGpx(circuits, 'CYBW circuits'));

// 2. Cross-country Springbank to Red Deer, exported as both GPX and KML.
const dep2 = departure(CYBW);
const xc = simulate({
  start: dep2.start,
  startTime: '2026-11-21T16:30:00Z',
  legs: [
    ...dep2.legs,
    { to: off(CYBW, 12, 8), altFt: 7500, speedKt: 80 },
    { to: off(CYQF, -12, -6), altFt: 7500, speedKt: 110 },
    { to: off(CYQF, 2.2, -6), altFt: CYQF.elevFt + 1000, speedKt: 100 },
    ...landing(CYQF),
  ],
  seed: 22,
});
write('cybw-cyqf.gpx', toGpx(xc, 'CYBW to CYQF'));
write('cybw-cyqf.kml', toKmlGxTrack(xc, 'CYBW to CYQF'));
write('cybw-cyqf-foreflight.kml', toForeFlightKml(xc, 'CYBW - CYQF'));

// 3. The same cross-country with a 12-minute GPS gap.
const t0 = xc[0]!.t;
write('cybw-cyqf-gap.gpx', toGpx(xc.filter((p) => p.t < t0 + 15 * 60_000 || p.t > t0 + 27 * 60_000), 'CYBW to CYQF with gap'));

// 4. Driving Calgary to Banff on the Trans-Canada: highway speeds, follows the terrain.
const drive = simulate({
  start: { lat: 51.0447, lon: -114.0719, altFt: 3438 },
  startTime: '2026-11-15T15:00:00Z',
  legs: [
    { to: { lat: 51.084, lon: -114.4 }, altFt: 3900, speedKt: 40 },
    { to: { lat: 51.06, lon: -114.8 }, altFt: 4200, speedKt: 59 },
    { to: { lat: 51.089, lon: -115.358 }, altFt: 4300, speedKt: 59 },
    { to: { lat: 51.178, lon: -115.57 }, altFt: 4540, speedKt: 45 },
  ],
  seed: 33,
});
write('driving-calgary-banff.gpx', toGpx(drive, 'Drive to Banff'));

// 5. Airline passenger, Calgary to Vancouver.
const airline = simulate({
  start: { ...off(CYYC, 0, -1.5), altFt: CYYC.elevFt },
  startTime: '2026-11-16T19:00:00Z',
  intervalSec: 5,
  legs: [
    { to: off(CYYC, 0, -3.5), altFt: CYYC.elevFt, speedKt: 140 },
    { to: off(CYYC, -60, -120), altFt: 37000, speedKt: 330 },
    { to: off(CYVR, 40, 130), altFt: 37000, speedKt: 470 },
    { to: off(CYVR, 0, 8), altFt: 1500, speedKt: 250 },
    { to: CYVR, altFt: CYVR.elevFt, speedKt: 140 },
  ],
  seed: 44,
});
write('airliner-yyc-yvr.gpx', toGpx(airline, 'YYC to YVR'));

// 6. Circuits with three GPS spikes (should be cleaned, not rejected).
const spiked: TrackPoint[] = circuits.map((p, i) => (i === 400 || i === 900 || i === 1500 ? { ...p, lat: p.lat + 0.2 } : p));
write('cybw-circuits-spikes.gpx', toGpx(spiked, 'CYBW circuits with GPS spikes'));

// 7. Very poor GPS: one fix in ten is wild (should be rejected).
const bad: TrackPoint[] = circuits.map((p, i) => (i % 10 === 5 ? { ...p, lat: p.lat + (i % 20 === 5 ? 0.3 : -0.3) } : p));
write('cybw-circuits-bad-signal.gpx', toGpx(bad, 'CYBW circuits, bad signal'));

// 8. Fabricated: a ruler-straight line, exact one-second fixes, no noise, constant speed.
const fake = simulate({
  start: { ...off(CYBW, 0, 1.2), altFt: CYBW.elevFt },
  startTime: '2026-11-22T18:00:00Z',
  legs: [
    { to: off(CYBW, 3, 3), altFt: 6000, speedKt: 110 },
    { to: off(CYQF, -3, -3), altFt: 6000, speedKt: 110 },
    { to: CYQF, altFt: CYQF.elevFt, speedKt: 110 },
  ],
  noiseM: 0,
  altNoiseM: 0,
  dropChance: 0,
  seed: 55,
});
write('fabricated-straight-line.gpx', toGpx(fake, 'Fabricated'));

// 8b. The same trip at other ground speeds (knots, wind included):
//   a trainer with a 60 kt tailwind (185), an SR22T-class piston (225),
//   a TBM-class turboprop (330), and that turboprop with a 50 kt tailwind (380).
for (const [file, cruise, alt, seed] of [
  ['tailwind-trainer-cybw-cyqf.gpx', 185, 7500, 55],
  ['fast-piston-cybw-cyqf.gpx', 225, 11500, 66],
  ['turboprop-cybw-cyqf.gpx', 330, 25000, 77],
  ['tailwind-turboprop-cybw-cyqf.gpx', 380, 28000, 99],
] as const) {
  const d = departure(CYBW);
  const pts = simulate({
    start: d.start,
    startTime: '2026-11-23T16:00:00Z',
    legs: [
      ...d.legs,
      { to: off(CYBW, 15, 10), altFt: alt, speedKt: 130 },
      { to: off(CYQF, -15, -8), altFt: alt, speedKt: cruise },
      { to: off(CYQF, 2.2, -6), altFt: CYQF.elevFt + 1000, speedKt: 140 },
      ...landing(CYQF),
    ],
    seed,
  });
  write(file, toGpx(pts, file.replace('.gpx', '')));
}

// 8c. A very long day: one ~5.7-hour loop east of Springbank at ~105 kt, back to CYBW.
// Used to test the daily taper (full points to 4 airborne hours, zero by 5).
{
  const d = departure(CYBW);
  const pts = simulate({
    start: d.start,
    startTime: '2026-11-24T15:00:00Z',
    legs: [
      ...d.legs,
      { to: off(CYBW, 10, 15), altFt: 7500, speedKt: 105 },
      { to: off(CYBW, 10, 290), altFt: 7500, speedKt: 105 },
      { to: off(CYBW, -270, 290), altFt: 7500, speedKt: 105 },
      { to: off(CYBW, -270, 10), altFt: 7500, speedKt: 105 },
      { to: off(CYBW, -8, 2), altFt: 5500, speedKt: 105 },
      ...landing(CYBW),
    ],
    seed: 88,
  });
  write('long-day-cybw-loop.gpx', toGpx(pts, 'Long day loop'));
}

// 8d. A drive from Springbank's apron to Banff's, over a mountain road that
// climbs about 3,000 ft in 25 minutes at highway speed. On altitude above its
// own ends it looks airborne; against the two airports' elevations the climb
// and descent are far too gradual for an aeroplane.
{
  const CYBA = { lat: 51.208222, lon: -115.540624, elevFt: 4583 };
  const apron = off(CYBW, 0.35, -0.2);
  const bApron = off(CYBA, 0.2, 0.2);
  const pts = simulate({
    start: { ...apron, altFt: CYBW.elevFt },
    startTime: '2026-11-25T16:00:00Z',
    legs: [
      hold(apron, CYBW.elevFt, 120),
      { to: off(CYBW, 0.8, -0.8), altFt: CYBW.elevFt, speedKt: 20 },
      { to: off(CYBW, 6, -30), altFt: CYBW.elevFt + 1500, speedKt: 52 },
      { to: off(CYBW, 9, -50), altFt: CYBW.elevFt + 3000, speedKt: 50 },
      { to: off(CYBA, -2, 12), altFt: CYBA.elevFt + 300, speedKt: 52 },
      { to: off(CYBA, 0.6, 1.2), altFt: CYBA.elevFt, speedKt: 45 },
      { to: bApron, altFt: CYBA.elevFt, speedKt: 15 },
      hold(bApron, CYBA.elevFt, 120),
    ],
    seed: 111,
  });
  write('mountain-drive-cybw-cyba.gpx', toGpx(pts, 'Mountain drive from Springbank to Banff'));
}

// 9. Files that are not usable tracks.
write('route-only.gpx', `<?xml version="1.0"?>
<gpx version="1.1" creator="planner" xmlns="http://www.topografix.com/GPX/1/1">
  <rte><name>CYBW-CYQF</name>
    <rtept lat="${CYBW.lat}" lon="${CYBW.lon}"><name>CYBW</name></rtept>
    <rtept lat="${CYQF.lat}" lon="${CYQF.lon}"><name>CYQF</name></rtept>
  </rte>
</gpx>
`);
write('no-timestamps.kml', `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Line only</name>
<LineString><coordinates>${xc.filter((_, i) => i % 60 === 0).map((p) => `${p.lon},${p.lat},${p.altM}`).join(' ')}</coordinates></LineString>
</Placemark></Document></kml>
`);
write('truncated.gpx', toGpx(circuits.slice(0, 200), 'Truncated').slice(0, 5000));
write('not-a-track.gpx', 'Flight from CYBW to CYQF, 1.2 hours.\n');
write('empty.gpx', '');
// Other formats pilots may try to upload: each gets its own plain message.
writeFileSync(join(OUT, 'zipped-track.kmz'), new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00]));
write('glider-log.igc', 'AXXX001 Example logger\nHFDTE141126\nHFPLTPILOTINCHARGE: Sample\nB1700005106424N11422334WA0120001203\nB1700015106425N11422335WA0120001203\n');
write('track-log.csv', 'Timestamp,Latitude,Longitude,Altitude,Speed\n2026-11-14T17:00:00Z,51.1070,-114.3722,1203,0\n2026-11-14T17:00:01Z,51.1071,-114.3723,1203,0\n');

console.log(`Wrote samples to ${OUT}`);

// 10. A tiny synthetic extract in the layout of the FAA Releasable Aircraft
// Database (ardata.pdf): comma-delimited, space-padded, header row, trailing
// comma. Registrant names here are placeholders; the importer never reads them.
{
  mkdirSync(join(OUT, 'registry', 'faa'), { recursive: true });
  const pad = (v: string, n: number) => v.padEnd(n, ' ');
  const line = (cols: [string, number][]) => cols.map(([v, n]) => pad(v, n)).join(',') + ',';
  const refHeader = ['CODE', 'MFR', 'MODEL', 'TYPE-ACFT', 'TYPE-ENG', 'AC-CAT', 'BUILD-CERT-IND', 'NO-ENG', 'NO-SEATS', 'AC-WEIGHT', 'SPEED', 'TC-DATA-SHEET', 'TC-DATA-HOLDER'];
  const refWidths = [7, 30, 20, 1, 2, 1, 1, 2, 3, 7, 4, 16, 50];
  const refs: string[][] = [
    ['2072738', 'CESSNA', '172S', '4', '1', '1', '0', '1', '4', 'CLASS 1', '0140', '3A12', 'TEXTRON AVIATION INC'],
    ['1152020', 'CIRRUS DESIGN CORP', 'SR22T', '4', '1', '1', '0', '1', '5', 'CLASS 1', '0000', 'A00009CH', 'CIRRUS DESIGN CORP'],
    ['7930050', 'PILATUS AIRCRAFT LTD', 'PC-12/47E', '4', '2', '1', '0', '1', '11', 'CLASS 2', '0000', 'A78EU', 'PILATUS AIRCRAFT LTD'],
    ['1062020', 'BEECH', '58', '5', '1', '1', '0', '2', '6', 'CLASS 1', '0000', '3A16', 'TEXTRON AVIATION INC'],
    ['2074515', 'CESSNA', '525', '5', '5', '1', '0', '2', '8', 'CLASS 2', '0000', 'A1WI', 'TEXTRON AVIATION INC'],
    ['7100410', 'ROBINSON HELICOPTER', 'R44 II', '6', '1', '1', '0', '1', '4', 'CLASS 1', '0000', 'H11NM', 'ROBINSON HELICOPTER CO'],
  ];
  write('registry/faa/ACFTREF.txt', [refHeader.join(','), ...refs.map((r) => line(r.map((v, i) => [v, refWidths[i]!] as [string, number])))].join('\r\n') + '\r\n');
  const mHeader = ['N-NUMBER', 'SERIAL NUMBER', 'MFR MDL CODE', 'ENG MFR MDL', 'YEAR MFR', 'TYPE REGISTRANT', 'NAME', 'STREET', 'STREET2', 'CITY', 'STATE', 'ZIP CODE', 'REGION', 'COUNTY', 'COUNTRY', 'LAST ACTION DATE', 'CERT ISSUE DATE', 'CERTIFICATION', 'TYPE AIRCRAFT', 'TYPE ENGINE', 'STATUS CODE', 'MODE S CODE', 'FRACT OWNER', 'AIR WORTH DATE', 'OTHER NAMES(1)', 'OTHER NAMES(2)', 'OTHER NAMES(3)', 'OTHER NAMES(4)', 'OTHER NAMES(5)', 'EXPIRATION DATE', 'UNIQUE ID', 'KIT MFR', ' KIT MODEL', 'MODE S CODE HEX'];
  const reg = (n: string, code: string, ta: string, te: string) =>
    [n, 'SN-TEST', code, '41514', '2015', '1', 'PLACEHOLDER OWNER', '1 TEST ST', '', 'TESTVILLE', 'MT', '59000', '1', '001', 'US', '20250101', '20150101', '1N', ta, te, 'V', '50000000', '', '20150101', '', '', '', '', '', '20310101', '00000001', '', '', 'A00000'];
  const masters = [
    reg('172TS', '2072738', '4', '1'),
    reg('22TST', '1152020', '4', '1'),
    reg('12PCT', '7930050', '4', '2'),
    reg('58BT', '1062020', '5', '1'),
    reg('525JT', '2074515', '5', '5'),
    reg('44RT', '7100410', '6', '1'),
  ];
  write('registry/faa/MASTER.txt', [mHeader.join(','), ...masters.map((r) => r.join(','))].join('\r\n') + '\r\n');
}

// 11. A tiny synthetic extract in the layout of Transport Canada's carscurr.txt
// (carslayout.txt): 47 quoted columns, no header, Latin-1, trailing count line.
{
  mkdirSync(join(OUT, 'registry', 'tc'), { recursive: true });
  const row = (mark: string, make: string, model: string, category: string, engine: string, engines: string, status = 'Registered') => {
    const f = new Array<string>(47).fill('');
    f[0] = mark.padStart(4, ' '); f[1] = 'Continuing Registration'; f[3] = make; f[4] = model; f[10] = category;
    f[15] = engine; f[17] = engines; f[38] = status; f[46] = mark;
    return f.map((v) => `"${v}"`).join(',');
  };
  const rows = [
    row('GTRN', 'Cessna', '172S', 'Aeroplane', 'Piston', '1'),
    row('FSRT', 'Cirrus', 'SR22T', 'Aeroplane', 'Piston', '1'),
    row('GPCX', 'Pilatus', 'PC-12/47E', 'Aeroplane', 'Turbo Prop', '1'),
    row('ITWN', 'Piper', 'PA-34-220T', 'Aeroplane', 'Piston', '2'),
    row('GJET', 'Cessna', '525', 'Aeroplane', 'Turbo Fan', '2'),
    row('GHEL', 'Robinson', 'R44 II', 'Helicopter', 'Piston', '1'),
    row('FOLD', 'Piper', 'PA-28-140', 'Aeroplane', 'Piston', '1', 'Registration Cancelled'),
    row('AAC', 'Piper', 'PA-28-235', 'Aeroplane', 'Piston', '1'),
  ];
  write('registry/tc/carscurr.txt', rows.join('\r\n') + '\r\n\r\n8 rows selected.\r\n');
}

// 12. A training flight with steep turns at altitude: two 360s of about 300 m
// radius at 100 kt, each in under 40 seconds. Over a 30-second window the
// aircraft hardly moves, though it never slows down.
{
  const d = departure(CYBW);
  const centre = off(CYBW, 12, 14);
  const alt = CYBW.elevFt + 2500;
  const orbit: Leg[] = [];
  for (let lap = 0; lap < 2; lap++) {
    for (let k = 1; k <= 12; k++) {
      const a = (k / 12) * 2 * Math.PI;
      orbit.push({ to: off(centre, 0.3 * Math.cos(a), 0.3 * Math.sin(a)), altFt: alt, speedKt: 100 });
    }
  }
  const steep = simulate({
    start: d.start,
    startTime: '2026-11-25T17:00:00Z',
    legs: [...d.legs, { to: off(centre, 0.3, 0), altFt: alt, speedKt: 95 }, ...orbit, { to: off(CYBW, 2.2, -4.5), altFt: CYBW.elevFt + 1000, speedKt: 100 }, ...landing(CYBW).slice(1)],
    seed: 121,
  });
  write('cybw-steep-turns.gpx', toGpx(steep, 'CYBW steep turns'));
}

// 13. A sharp reversal at altitude (a hairpin turn over a point of interest):
// for a few seconds the ground speed drops below flying speed in mid-air.
{
  const d = departure(CYBW);
  const turn = off(CYBW, 15, 10);
  const alt = CYBW.elevFt + 3000;
  const hairpin = simulate({
    start: d.start,
    startTime: '2026-11-26T17:00:00Z',
    legs: [...d.legs, { to: turn, altFt: alt, speedKt: 105 }, { to: off(turn, 0.02, 0), altFt: alt, speedKt: 20 }, { to: off(CYBW, 2.2, -4.5), altFt: CYBW.elevFt + 1000, speedKt: 105 }, ...landing(CYBW).slice(1)],
    seed: 131,
  });
  write('cybw-hairpin.gpx', toGpx(hairpin, 'CYBW hairpin'));
}

// 14. Odd but real-world exports of the cross-country (same flight as cybw-cyqf):
{
  const gpx = toGpx(xc, 'CYBW to CYQF');
  // Times written without a zone (UTC by the GPX standard), with a space instead of "T".
  write('odd-local-times.gpx', gpx.replace(/<time>(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(\.\d+)?Z<\/time>/g, '<time>$1 $2</time>'));
  // A logger's junk: fixes at 0,0 before the GPS locks, an out-of-range fix, and unreadable heights.
  let k = 0;
  write('odd-junk-points.gpx', gpx.replace(/<trkpt /g, (m) => {
    k++;
    if (k === 1) return '<trkpt lat="0" lon="0"><ele>0</ele><time>2026-11-21T16:29:50Z</time></trkpt>\n      <trkpt ';
    if (k === 400) return '<trkpt lat="91.5" lon="-114.2"><time>2026-11-21T16:45:00.500Z</time></trkpt>\n      <trkpt ';
    return m;
  }).replace(/<ele>([\d.]+)<\/ele>/g, (m, e, off) => (off % 7 === 0 ? '<ele>n/a</ele>' : m)));
  // KML coordinates separated by commas, as some tools write them.
  write('odd-comma-coords.kml', toKmlGxTrack(xc, 'CYBW to CYQF').replace(/<gx:coord>(\S+) (\S+) (\S+)<\/gx:coord>/g, '<gx:coord>$1,$2,$3</gx:coord>'));
  // KML with one Placemark per fix (a Point and a TimeStamp each).
  const pms = xc.map((p) => `    <Placemark><TimeStamp><when>${new Date(p.t).toISOString()}</when></TimeStamp><Point><coordinates>${p.lon.toFixed(7)},${p.lat.toFixed(7)},${(p.altM ?? 0).toFixed(1)}</coordinates></Point></Placemark>`).join('\n');
  write('odd-point-placemarks.kml', `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n  <Document>\n    <name>CYBW to CYQF</name>\n${pms}\n  </Document>\n</kml>\n`);
}
