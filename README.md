# Airspace (working name)

A territory game for general aviation pilots: upload a flight, fill in a hex
map, collect airports, compete at your home airport. A game only: not for
navigation and not a logbook.

## Status: milestone 1, the track pipeline

Works today, with tests:

- Parse GPX and KML (including KML `gx:Track`), with a specific error for each kind of bad file
- Clean and validate tracks: GPS spikes removed, gaps split, ground travel, airline flights and bad signal rejected, fabricated-looking tracks flagged
- Turn airborne segments into H3 hexes (resolution 7), never across gaps or while taxiing
- Spot duplicates: same file (SHA-256) and same flight in a different format
- A plain debug map to see tracks and hexes

Not built yet: server, accounts, scoring, airports, ADS-B import, the app.

All sample tracks in `samples/` are **synthetic** (generated around Springbank, CYBW).
No real ForeFlight or Garmin Pilot file has been tested yet.

## Run it

Needs Node 22+.

```sh
npm install
npm test                 # 31 tests: parsing, validation, hexes, duplicates
npm run typecheck
npm run process -- samples/*.gpx samples/*.kml          # summary per file
npm run process -- path/to/your-flight.gpx              # try your own file
npm run debug-map -- samples/cybw-circuits.gpx samples/cybw-cyqf.gpx
open debug/map.html      # macOS; on Windows: start debug/map.html
npm run samples          # regenerate the synthetic samples
```

The debug map loads OpenStreetMap tiles for the background, so it needs internet.

## Layout

```
packages/core/   shared TypeScript rules: parse, validate, hex, dedupe, config
  src/config.ts  every tunable game value (one place)
scripts/         sample generator, CLI, debug map
samples/         synthetic test tracks; samples/real/ for pilot-supplied files
```

The core package has no Node-only dependencies so the same code can run on the
server (Supabase Edge Functions / Deno) and on the phone.
