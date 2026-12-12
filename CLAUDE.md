# CLAUDE.md: decisions and conventions

## Product principles (override feature requests)
1. Safety first: never reward speed, altitude, low flying, long duty days or short time windows. No countdown spawns.
2. Nothing to do in the cockpit. No in-flight notifications.
3. Fun alone: personal map and airport collection must work with one user.
4. Fair to newcomers: more hours must not automatically win. Nothing paid affects standings.
5. Private by default: tracks and tail numbers hidden until the user shares.
6. A game only: not navigation, not an official logbook.

## Decisions so far
- Stack: TypeScript everywhere. Expo (React Native) app later, Supabase (Postgres + PostGIS, Canada Central region), MapLibre for maps.
- Backend first: pipeline, server and scoring are built and tested before design work.
- Scoring is authoritative on the server only. The phone may preview, never score.
- H3 resolution 7 for both maps (config). Hexes only from airborne segments.
- All tunable values live in `packages/core/src/config.ts`; scored flights record `gameConfig.version`.
- Speed and altitude are used only to reject impossible tracks, never to score.
- A recording must start before take-off and end after landing (file edges are treated as ground for the ground-travel check).
- ADS-B identifies an aircraft, not a pilot: it can verify a claimed flight, never award territory on its own.
- Launch testbed: Springbank (CYBW). Canada and US.

## Conventions
- `packages/core` must stay runtime-neutral: no `node:` imports, no Buffer. Use TextEncoder and Web Crypto.
- Import with explicit `.ts` extensions.
- Errors users can see are `TrackError` with a stable `code` and a plain-language message written for pilots.
- Every rule gets a test with a sample file. Synthetic samples come from `scripts/generate-samples.ts`; never hand-edit them.
- Secrets never go in the repo. `.env.example` lists names only.
- Don't call a milestone done until tests, typecheck and the CLI have been run.

## Known limits (milestone 1)
- Ground-travel check uses altitude relative to the track's own ground points; no terrain model yet. A drive over a high mountain pass could pass. Airport elevations (milestone 3) will tighten it.
- Fabrication flags catch generated straight lines, not careful fakes.
- KML layout is based on the gx:Track standard; real ForeFlight exports are untested.
