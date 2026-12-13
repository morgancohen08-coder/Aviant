/**
 * Run the pipeline on track files and print a summary.
 *   npm run process -- <files...> [--airports airports.csv]
 * With --airports (an OurAirports CSV, e.g. samples/airports/ourairports-alberta.csv)
 * it also names the airports visited and applies the airport-elevation climb check,
 * as the server does.
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { airportClimbCheck, fileHash, groundStops, isSuspicious, nearestAirport, parseOurAirports, processTrackFile, TrackError, type Airport } from '../packages/core/src/index.ts';

const args = process.argv.slice(2);
const ai = args.indexOf('--airports');
const airports: Airport[] | null = ai >= 0 ? parseOurAirports(readFileSync(args[ai + 1]!, 'utf8')) : null;
const files = args.filter((_, i) => ai < 0 || (i !== ai && i !== ai + 1));

for (const file of files) {
  const bytes = readFileSync(file);
  try {
    const { parsed, track, cells } = processTrackFile(bytes);
    let visits: string[] | undefined;
    if (airports) {
      const stops = groundStops(track);
      const apts = stops.map((s) => nearestAirport(s, airports));
      visits = stops.map((s, i) => `${s.kind}:${apts[i]?.ident ?? '-'}`);
      const dep = apts[stops.findIndex((s) => s.kind === 'departure')], arr = apts[stops.findIndex((s) => s.kind === 'landing')];
      const climb = airportClimbCheck(track, dep?.elevationFt ?? null, arr?.elevationFt ?? null);
      if (climb.departureOk === false && climb.arrivalOk === false) {
        throw new TrackError('GROUND_TRAVEL', 'This looks like ground travel, not a flight: it left and arrived at airports without climbing or descending like an aircraft.');
      }
      if (climb.departureOk === false || climb.arrivalOk === false) track.flags.push('WEAK_CLIMB');
    }
    console.log(JSON.stringify({
      file: basename(file),
      result: isSuspicious(track.flags) ? 'scored, held for review' : 'scored',
      format: parsed.format,
      points: track.points.length,
      droppedPoints: track.droppedPoints,
      segments: track.segments.map((s) => `${s.airborne ? 'air' : 'ground'}:${s.points.length}`).join(' '),
      airborneMin: Math.round(track.stats.airborneSec / 60),
      airborneKm: Math.round(track.stats.airborneDistanceKm),
      hexes: cells.length,
      ...(visits ? { visits } : {}),
      flags: track.flags,
      sha256: (await fileHash(bytes)).slice(0, 12),
    }));
  } catch (e) {
    if (e instanceof TrackError) console.log(JSON.stringify({ file: basename(file), result: 'rejected', code: e.code, message: e.message }));
    else throw e;
  }
}
