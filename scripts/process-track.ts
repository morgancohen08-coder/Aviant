/** Run the pipeline on track files and print a summary. Usage: npm run process -- <files...> */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileHash, isSuspicious, processTrackFile, TrackError } from '../packages/core/src/index.ts';

for (const file of process.argv.slice(2)) {
  const bytes = readFileSync(file);
  try {
    const { parsed, track, cells } = processTrackFile(bytes);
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
      flags: track.flags,
      sha256: (await fileHash(bytes)).slice(0, 12),
    }));
  } catch (e) {
    if (e instanceof TrackError) console.log(JSON.stringify({ file: basename(file), result: 'rejected', code: e.code, message: e.message }));
    else throw e;
  }
}
