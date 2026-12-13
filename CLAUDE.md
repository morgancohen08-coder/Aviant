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
- H3 resolution 7 for both maps (config), chosen by Morgan. Hexes only from airborne segments. Tracks are stored, so a later grid change can be recomputed.
- Aircraft classes are point weights on the one grid (trainer 1, high-performance 0.5, turboprop 0.25). Boundaries are published max cruise KTAS: trainer up to 160, high-performance up to 250, turboprop up to 340. A flight moves up a class only when 5-minute sustained ground speed beats the class top by more than the 40 kt wind allowance. Speed alone can't catch a slower-class claim within that margin; aircraft type from the registration is the planned fix.
- Time is Zulu (UTC) everywhere, from the track's GPS timestamps: days, seasons, grace period.
- No daily hex cap. Taper instead, over a rolling 12 hours (no midnight reset; Morgan's choice): full points while under 4 airborne hours in the previous 12 h, linear to 0 at 5. Applies to hexes and distance. Personal map unaffected.
- Three maps (Morgan): Personal (permanent, no points); Ranked (last pilot to fly a hex owns it, by flight time, monthly reset; won by hex-days held, which also scores area crowns; `ranked.changeHandsOncePerDay` off because hold time removes the month-end rush); Club (each club pilot +1 armor, rival pilot −1, never 0 once flown so a steal jumps to 1, cap `clubs.maxArmor` 5, monthly reset). The worker replays a whole month (`recomputeSeason`, `rankedReplay`/`clubReplay` in core) on every change. Class weights now only affect distance.
- Clubs: anyone can start one (code to join), one club per pilot, `clubs.maxMembers` 30, membership counts from the next Monday 00:00Z until left (`npm run try` counts members from the start via `game_settings.club_join_next_week`, so testers see club maps for older flights). Joining or leaving replays the pilot's months. Crew in one aircraft count once for a club.
- Shared flights: option A, both pilots get full points. Crew code (7 days), one crew member per flight, refused if it overlaps another flight of theirs; `flight_pilots` view = owner ∪ crew.
- Leaderboards tab (`leaderboard(board, category, period, scope)` in SQL): Ranked (pilots) and Club, categories hex-days held, new hexes, new airports, distance, days flown, crowns (pilots, month/all only), over 7 days / this month (Zulu) / all time, near my home airport or everyone; plus region crowns this week. No hours board (Morgan agreed to capped versions): days flown counts one per Zulu day, distance is the tapered class-weighted distance. Club values add up current members. New-hexes and airports ignore flights whose latest ADS-B check failed.
- Airports: OurAirports (public domain), Canada and US, types large/medium/small airport and seaplane base (`npm run airports`). A visit is a ground segment (full stop, departure or landing) within 2 NM; touch-and-goes and low passes never count (principle 1).
- Aircraft type: FAA register (`npm run registry:faa`; no licence terms stated on the FAA page). Store only registration, make, model, engine, engines, speed and class; never owner names or addresses. The register class is a floor under the pilot's claim. Canadian types come from Transport Canada's CCAR bulk zip (`carscurr.txt` only; never import `carsownr.txt`), Open Government Licence: the app must show "Contains data provided by the Government of Canada", no endorsement implied, no government logos, no re-identifying individuals. CCAR lists no speeds: classes come from engine type, engine count and `modelClasses` in config (checked models only).
- Regions: the Calgary area split into 8 named sectors (`config.regions`: a ring 20 to 70 km around CYYC, every hex given to the nearest seed, so sectors meet on hex edges; the city and CYYC control zone are in no region; old ids kept; synced by the worker). The map draws the borders (`regionOutline`) and tappable names that zoom in and show this week's crowns. Weekly (Monday 00:00Z) and monthly crowns: area regions by hex-days held in their hexes, airports by distinct Zulu days with a landing (never circuits). Titles in three forms per pilot (King/Queen/Monarch, Prince/Princess/Heir, Duke/Duchess/Noble). Weekly bonus 3/2/1 on a separate crowns board, only where at least `minContenders` pilots competed. No 1.5x multipliers anywhere.
- A weekly GitHub workflow parses the real OurAirports and FAA files to catch format changes.
- All tunable values live in `packages/core/src/config.ts`; scored flights record `gameConfig.version`.
- Speed and altitude are used only to reject impossible tracks, never to score.
- A recording must start before take-off and end after landing (file edges are treated as ground for the ground-travel check).
- ADS-B identifies an aircraft, not a pilot: it can verify a claimed flight, never award territory on its own.
- Launch testbed: Springbank (CYBW). Canada and US.
- Basemap: OpenFreeMap (free, no key, commercial use allowed, attribution, no SLA) via `EXPO_PUBLIC_MAP_STYLE_URL`. Paid fallbacks if it proves unreliable: Stadia Starter or MapTiler Flex (their free tiers bar commercial use), or self-hosted Protomaps.
- Phone builds: Expo dev client + EAS (`apps/mobile/eas.json`). App name, slug, scheme and bundle ID live in `apps/mobile/brand.json` only, so the placeholder name can change.
- ADS-B provider: Flightradar24 Explorer planned (pending their written answers). adsb.lol is ODbL: commercial use allowed but share-alike conflicts with private-by-default, so internal testing only.
- ADS-B data is fetched, compared in memory and discarded. Only `adsb_checks` (result, reason, two shares) is stored. Never persist provider positions.
- An ADS-B fail never removes personal-map hexes; competitive scoring (later) will use the check result.
- Hexes are computed in TypeScript (no h3 extension in Supabase); stored as bigint.
- Users never write results: only the worker (service role / direct DB) writes flights' results, cells and checks. RLS gives users read access to their own rows, plus delete on their own flights.
- Work queue is the `jobs` table (FOR UPDATE SKIP LOCKED), not pgmq, to keep it portable and testable.

- `npm run try` (scripts/try-local.ts, guide in TRY-IT.md) runs everything locally for testers. It sets `allSeasonsOpen` so old flights score; production never sets it.
- `npm run try:ios` (scripts/try-ios.ts, guide TRY-ON-IPHONE.md) builds the native app with Xcode for the Simulator or a free-Apple-ID iPhone, no paid accounts. `LOCAL_TEST_BUILD=1` allows plain http to the Mac; store builds never set it. Apple's program is 99 USD per membership year (no monthly option); Morgan declined it for now.
- `npm run try:phone` serves the web app on the Wi-Fi (0.0.0.0) and points it at the Mac's LAN address, so an iPhone uses it in Safari. App Store Expo Go is stuck on SDK 54 (Expo, May 2026), so Expo Go is not a path for this SDK 58 app.
- Uploads are labelled by file name (`trackContentType`), never the browser's type: browsers often give .gpx none and storage refuses an empty Content-Type.
- Design: original look (no other app's art). Default is white with blue accents (Morgan). Colour themes in `apps/mobile/src/theme.ts` are triadic (primary = yours/accent, +120 deg = other pilots, -120 deg = new/club); Settings tab picks theme and Auto/Light/Dark (`lib/settings.ts`, stored on the device). Spacing comes from `space` in theme.ts; keep screens breathable. iPad and wide web get a sidebar (`WIDE` 768). Ownership is never shown by colour alone: yours solid outline, others dashed.
- Motion and glass (`lib/motion.ts`, `components/GlassTabBar.tsx`): phones get a floating tab bar with a bubble that springs to the active tab. Material: Apple's Liquid Glass via `expo-glass-effect` on iOS 26+ (only visible on an iOS 26 device or simulator), `expo-blur` on older iOS and web, a frosted opaque surface on Android, solid when Reduce Transparency is on. Every animation checks `useStill()` (app Reduce motion switch or the phone's). Buttons spring on press; main segmented choices slide a pill. Screens leave `barSpace` at the bottom; the map runs under the bar (`useBarRoom`). Wide screens keep the sidebar.
- Reveal: the pilot's emblem leads the route (`HexMap` `headMarker`); a stamp drops at each new airport, and when the reveal was opened right after scoring (`?fresh=1`) the new stamps drop into the collection on the way out.
- Logo: original blue inverted V reading as an "A" with a hex crossbar (`components/Logo.tsx`, icons from `scripts/make-icons.mjs`, light/dark/tinted iOS icons). The earlier white-with-blue-chevron icon was Expo's template placeholder: never ship it.
- Emblems: shape, colour, symbol and finish from fixed lists in `packages/core/src/emblem.ts`, checked by `valid_emblem` in the database (keep both in step; a test checks it). No uploaded images. Shop extras (aircraft symbols with 3D shading, badge shapes, 3D finishes, colours) need a `pilot_items` row, checked by the `emblem_owned` trigger.
- Coins (`coin_ledger`, one row per pilot/reason/ref so nothing pays twice; spending locks the wallet): earned from weekly challenges (3 per Zulu week, first swap free then `REROLL_COST`; templates in `challenge_templates`, counting only scored flights of that week; `challenges_any_week` setting is for `npm run try` and e2e only) and the gift box (7-day login track, `GIFT_TIERS`, one missed day forgiven, a quiet dot on the tab, never a notification). Spent in the daily shop (`shop_items` mirrors `SHOP_ITEMS` in `packages/core/src/shop.ts`; 6 items per Zulu day, same for everyone). Cosmetic only. Coin packs are a stub until App Store/Google Play IAP exists; never sell anything that affects standings.
- Milestones (`packages/core/src/milestones.ts`): only counts that go up. No streaks that break, nothing for speed, altitude, duty length or time windows. Some unlock a title (Aviator, Navigator, Captain…) or a banner frame (`packages/core/src/rewards.ts`, mirrored in the `rewards` table; a test keeps them in step). Pilots wear them only through `equip_reward`, which checks `my_progress` on the server; never for sale. Profile shows lifetime totals (hours included, personal only, never ranked), achievements and the passport (airports screen moved out of the tabs to `/airports`).
- Story cards are 1080x1920 SVG, shared through the system share sheet. Never show the track, registration or exact position, only the hex shape. Instagram's direct Stories link needs a Meta app ID, so it waits for Morgan.
- ForeFlight hand-off: iOS document types for GPX and KML plus `+native-intent.tsx` route to `/import`; `expo-sharing` adds a share extension (off in `LOCAL_TEST_BUILD`) and Android share target. Untested on a device.
- Flightradar24: `packages/server/src/fr24.ts`, on when `FR24_API_TOKEN` is set on the worker. Endpoints from FR24's official SDKs (flight-summary/light by registration, then flight-tracks). Registration format and altitude unit unverified; altitude unused.
- Deploy: Supabase Canada (Central), worker as the root `Dockerfile` on any always-on container host, `npm run cloud:check` before launch (DEPLOY.md). Store steps and privacy labels in STORE.md.
- Find pilots (`/pilots`, `/pilot/[seed]`): only pilots with `profiles.discoverable` (off by default, Settings) appear in `search_pilots` or have a `pilot_profile`: name, emblem, title, frame, club and counts; never flights, times, places, home airport or registrations. Follows via `follow_pilot` (by seed), `my_following`; a block removes follows both ways and hides each from the other. Leaderboards add a Following scope (me + people I follow).
- User-generated names (guideline 1.2): `blocked_terms` filter via triggers on profiles and teams (keep false positives out: whole-word by default, real names like "Dick Rutan" must pass); `report_content`, `block_pilot`/`my_blocks` by `seed` (md5 of id, never the raw id); `profiles.suspended_at` keeps a pilot off boards. Moderation only through `npm run moderate`.

## Conventions
- `packages/core` must stay runtime-neutral: no `node:` imports, no Buffer. Use TextEncoder and Web Crypto.
- Import with explicit `.ts` extensions.
- Errors users can see are `TrackError` with a stable `code` and a plain-language message written for pilots.
- Every rule gets a test with a sample file. Synthetic samples come from `scripts/generate-samples.ts`; never hand-edit them.
- Secrets never go in the repo. `.env.example` lists names only.
- Don't call a milestone done until tests, typecheck and the CLI have been run.
- Schema changes go in a new file in `supabase/migrations/`; never edit an applied migration once it is on main.
- Backend tests need `npm run db:start`; they skip themselves otherwise.

- Ground-travel check, second stage (server): within 180 s of leaving the ground at a known airport the track must be 500 ft above that airport's elevation, and likewise before touchdown. Both ends known and both failing → rejected GROUND_TRAVEL; one failing → flag WEAK_CLIMB (held for review). No known airport at either end → no extra check (fair to off-airport and unlisted strips).

## Known limits
- No terrain model. A drive over a mountain pass that starts or ends away from any listed airport is only caught by the track-only check.
- Fabrication flags catch generated straight lines, not careful fakes. A flagged ('held') flight is on the personal map only until it's confirmed: an ADS-B pass clears it (`holds.clearOnAdsbPass`; ADS-B verifies the pilot's own upload, never adds territory), or a reviewer clears or keeps it (Profile > Review held flights; reviewers are added only by the operator with `npm run reviewer -- add <email>`; they see the path and display name, never the registration). The app explains holds on the flight, reveal and maps. Synthetic test files need GPS wander to score.
- KML layout is based on the gx:Track standard; real ForeFlight exports are untested.
- KMZ, CSV and IGC are recognised and refused with a plain message (ZIPPED_FILE, UNSUPPORTED_FORMAT); support waits for real files.
