# Aviant (working name; the repository is still called airspace)

**Want to try it?** [TRY-IT.md](TRY-IT.md) runs the whole game on your computer with one command (`npm run try`), no accounts needed. [TRY-ON-IPHONE.md](TRY-ON-IPHONE.md) shows the real phone app in the iOS Simulator or on your iPhone, free.

A territory game for general aviation pilots: upload a flight, fill in a hex
map, collect airports, compete at your home airport. A game only: not for
navigation and not a logbook.

## Status

**Milestone 1, track pipeline (done):** parse GPX and KML, validate (GPS spikes removed, gaps split; driving, airline flights and bad signal rejected; fabricated-looking tracks flagged), turn airborne segments into H3 hexes (resolution 7), spot duplicates, plain debug map.

**Milestone 2, backend (done):**

- Supabase schema with row-level security: profiles (pseudonym by default), aircraft, flights, flight tracks, flight hexes, the permanent personal map, ADS-B check results, a job queue
- Upload flow: the app uploads to private storage under the pilot's own folder, then calls `submit_flight`; the worker processes the job
- Worker: scores the flight, fills the personal map, counts new hexes, catches duplicates (same file, or the same flight in another format)
- ADS-B verification: if the pilot gives a registration, the worker fetches that aircraft's ADS-B track, compares it with the upload in memory, and stores only pass / fail / no data / error with a reason. ADS-B never adds or removes territory on its own. Provider errors retry after an hour
- Delete a flight (personal map rebuilt, file removed) and delete the account (every row and file removed)

**Milestone 3, competitive scoring (done):**

- Monthly seasons and days in Zulu time (UTC), from the track's own timestamps. Per pilot, per hex, per day: one scoring event worth the aircraft class weight (trainer 1, high-performance 0.5, turboprop 0.25). Class boundaries are published max cruise speeds (up to 160 / 250 / 340 KTAS); a flight is bumped up when its sustained ground speed beats its class by more than a 40 kt tailwind allowance
- Taper over a rolling 12 hours: full points while the pilot has under 4 airborne hours from flights that landed in the previous 12 (a flight counts until 12 hours after its landing), falling in a straight line to 0 at 5. No midnight reset. Later flying still fills the personal map
- Hex holder (the ranked map, updated by milestone 8): the last pilot to fly the hex, by flight time. Only pilots who opted in appear. Takeovers are recorded per flight
- Boards per home airport: hexes held, new personal hexes this season, distance (class- and taper-weighted)
- Flights that fail the ADS-B check earn no points (personal hexes stay). Deleting a flight re-scores its days. Seasons close 3 days after month end

**Milestone 4, airports and aircraft types (done):**

- Airports from OurAirports (public domain): all 18,780 airports and seaplane bases in Canada and the US load with `npm run airports`
- A visit is a full stop, departure or landing within 2 NM of an airport. Touch-and-goes and low passes don't count
- Each pilot's airport collection (stamps), rebuilt when a flight is deleted, and a new-airports-this-season board
- US aircraft types from the FAA register (`npm run registry:faa <unzipped dir>`): the register's class is a floor under the pilot's claim. Only make, model, engine and speed are stored, never owner details. Against the real file: 271,903 fixed-wing aircraft; 107,694 have no class (single pistons with no listed speed, and jets), so the claim and track decide for those

- Canadian aircraft types from Transport Canada's register (`npm run registry:tc <carscurr.txt>`; the owner file is never read). 29,532 registered aeroplanes in the current file; the register lists no speeds, so classes come from engine type, engine count and a short list of checked models (SR22, G36)

**Milestone 5, regions and crowns (done):**

- 8 separate named areas around Calgary: Crossfield, Beiseker, Strathmore, Blackie, Okotoks, Longview, Elbow, Cochrane. The space between them belongs to nobody, so busy routes aren't worth crowding, and the CYYC control zone, the city, and the Springbank and Okotoks circuits are in no region (updated in milestone 12)
- Weekly (Monday 00:00Z) and monthly standings: most hex-days held in a region's hexes (milestone 8); ties go to whoever got there first
- Every airport is a region too, crowned by distinct Zulu days with a landing. Circuits and touch-and-goes add nothing
- Crown standings show the place number (#1, #2, #3)
- Weekly crown bonus (3, 2, 1) on its own crowns board, only where at least two pilots competed that week

**Milestone 6, first app (in progress):** Expo app in `apps/mobile` (working name Aviant, set in `apps/mobile/brand.json`)

**Milestone 7, post-flight reveal:** after an upload is scored the flight opens by itself: the route draws, new hexes pop in, hexes taken from other pilots show who they were taken from (only while that pilot is on the boards), airports are stamped and totals count up. Skippable, replayable from the flights list, and instant when the phone asks for reduced motion. One server call (`my_flight_reveal`, owner only) feeds it; the timeline is `planReveal`/`revealFrame` in core.

- Sign in, upload a GPX/KML after landing (with optional private registration and aircraft class), flight list with results and delete
- Personal map of every hex flown, airport collection, boards (hexes held, new hexes, distance, new airports, crowns) by home airport and month, region crowns this week
- Profile: display name, home airport, opt-in to the competitive map (off by default), title form, sign out, delete account, data attributions
- Tested: the web build, end to end in a browser against a local Supabase (`npm run app:e2e`). Not yet run on an iPhone or Android device; the native map needs a development build
- The basemap needs a tile provider; dev uses the MapLibre demo style

**Milestone 8, shared flights and three maps:**

- Shared flights: the uploader gets a 6-character crew code; the other pilot enters it and both get full points. One crew member per flight; refused if it overlaps another of that pilot's flights; either can leave or remove
- Three maps, toggled on the map tab:
  - Personal: every hex you've ever flown. Never fades, no points
  - Ranked: the last pilot to fly a hex owns it, by flight time (a late upload of an earlier flight takes nothing). Resets monthly. The ranked board and area crowns are won by hex-days held: one hex owned for one day is one hex-day
  - Club: clubs anyone can start (code to join, up to 30 pilots, one club at a time, counts from the next Monday 00:00Z). Each club pilot who flies a hex adds 1 armor (cap 5); a rival pilot takes 1 off; once flown a hex is never empty, so a steal jumps straight to 1 for the new club. Two pilots in one aircraft count once. Resets monthly. Clubs board: hexes held
- Each month is replayed from scratch when anything changes (upload, delete, crew, opt-in), so the order of uploads never matters

**Milestone 9, design and engagement:**

- Original look with its own colours and icons, light and dark mode that follow the phone, a full-bleed map with floating controls, a sidebar on iPad (wide screens), and layouts that work in both orientations
- Pilot emblem: pick a shape, colour and symbol (or initials). It shows on boards, regions, share cards and the profile. The database only accepts the options the app offers, so no uploaded images (nothing to moderate)
- Milestones and explorer levels (Profile): hexes, airports, months flown, flights, takeovers, regions, crew flights, club. Counts only go up; nothing breaks if you don't fly, and nothing rewards speed or long days (principle 1). One server call, `my_progress()`
- Story cards (1080x1920, Instagram Stories size) for a flight, a board rank or a milestone: a preview, then the phone's share sheet (on the web, a PNG download or share). No track, registration or map position goes on a card, only the hex shape
- Getting flights in: a guide (ForeFlight, other apps, files). On iOS the app registers as a viewer for GPX and KML, so ForeFlight's Track Logs > Send To > Open in... lists Aviant, and an import screen takes the file straight to the reveal. A share extension and Android share target are set up through `expo-sharing`. **Untested on a real device** (needs a Mac and a development build); the share extension is off in `LOCAL_TEST_BUILD` because free Apple IDs can't create App Groups
- Dark basemap: `EXPO_PUBLIC_MAP_STYLE_URL_DARK`, default OpenFreeMap `/styles/dark` (URL not verified in their docs); the map falls back to the light style if it fails to load
- Screenshots of every screen: `SHOTS_DIR=<dir> npx tsx e2e/screens.e2e.mts` in `apps/mobile` (after a web export)

**Milestone 10, launch prep:**

- Flightradar24 adapter (`packages/server/src/fr24.ts`): built from Flightradar24's own SDKs, tested against a stand-in, switched on by `FR24_API_TOKEN` on the worker. Never run with a real token yet
- Worker container (`Dockerfile`), read-only readiness check (`npm run cloud:check`) and the cloud guide [DEPLOY.md](DEPLOY.md)
- Safety for names others see (App Store guideline 1.2): a name filter, report and block from any board row, blocked pilots in Profile, and operator moderation (`npm run moderate -- reports`). Suspended pilots leave the boards; their own map stays
- Original app icon (`scripts/make-icons.mjs`), support contact and policy links from `brand.json`, and the store guide with privacy-label answers [STORE.md](STORE.md)

**Milestone 11, look, feel and engagement:**

- Tabs: My map, Flights, Leaders, Challenges, Shop, Profile (Settings opens from the gear on Profile). On every screen size a floating glass tab bar with a bubble that springs to the active tab: Apple's Liquid Glass on iOS 26+ (`expo-glass-effect`), blur on older iOS, CSS glass in the browser, frosted on Android, solid with Reduce Transparency. Every animation is skipped with Reduce motion (app switch or phone setting). **Liquid Glass and haptics are untested** (need an iOS 26 device or simulator)
- Settings: Auto/Light/Dark (Auto follows the sun at your home airport), the home-screen icon colour (7 choices; installed app only, untested on a device), Reduce motion, and "Let other pilots find my profile" (off by default). White with blue accents
- Leaders tab: Ranked and Club boards; hex-days held, new hexes, new airports, distance, days flown, crowns; 7 days, this month, all time; near my home airport, everyone, or people I follow. No hours board (principle 4)
- Reveal: your emblem leads the route; a stamp drops at each new airport and, right after scoring, flies into your passport on the way out
- Profile: banner, lifetime totals (hours included, personal only), achievements like Steam's that unlock titles (Aviator, Navigator, Captain...) and banner frames, worn only after the server checks them; the passport moved to its own screen
- Coins, all cosmetic: 3 weekly challenges (first swap free, then 40 coins) and 7-day daily rewards for logging in, together on the Challenges tab (one missed day forgiven, a quiet dot on the tab, never a notification), and a Shop tab: 6 original items a day (3D aircraft symbols, badge shapes, finishes, colours), the same for everyone each Zulu day. plus coin packs, a stub until App Store / Google Play purchases exist
- Find pilots: opt-in public profiles (name, emblem, title, frame, club and counts; never flights, places, times or registrations), search by name, follow, block
- Map: Calgary sector borders and tappable names that zoom in and show this week's crowns
- Share cards in five styles (Sky, Midnight, Sunset, Paper, and Clear, a transparent sticker), laid out inside Instagram's safe area. A small share button on every earned achievement and every flight

**Milestone 13, Morgan's second round:**

- Your aircraft: the emblem symbol is now always an aircraft (single engine, twin, seaplane, helicopter, ultralight and motor glider free; delta-wing and twin-tail fighters, business jet, cargo jet, twin-jet, tri-jet and four-engine jumbo airliners, turboprop, four-engine propliner, biplane, glider, bush plane, gyroplane and balloon in the shop, previewed in the emblem editor), drawn top-down with 3D shading in your colour. It's your animated map avatar: propellers spin, it floats over its shadow, it points along the route on the reveal and waits where your latest flight ended
- Flight share cards lead with the route flown, like a run on Strava (a switch hides it), distance as the headline and hex counts at the bottom; wider margins on every card
- A short bio on your profile (filtered like names; others see it only on a public profile)
- Upload order can't be gamed: deleting a flight and uploading it again restores exactly the same totals, and an older flight uploaded later no longer makes its hexes "new this week"

**Milestone 14, more aircraft and polish:**

- Seven more aircraft (see above); your 3D aircraft now sits beside your badge on Profile and public profiles, and shop aircraft are shown as they'd fly
- The stamp that drops on the reveal casts a round shadow (no square box behind it)
- The reveal keeps Replay, Share and Done on screen on every size, and the map keeps the whole route in view
- Settings can't save before your profile has loaded, so a slow connection can never blank your name

**Held flights:** a track that looks computer-made is held: on the personal map only. It's cleared when it passes the ADS-B check, or by a reviewer (Profile > Review held flights) who can clear it or keep it held, with a note to the pilot. Reviewers are added by the operator: `npm run reviewer -- add <email>`.

Not done yet (needs Morgan's accounts): a real Flightradar24 token, the cloud project, store builds, in-app purchases for coin packs, a Meta app ID for direct Instagram Stories sharing, and testing on a real iPhone.

## Data sources and attribution

- Airports: [OurAirports](https://ourairports.com/data/), public domain.
- US aircraft: FAA Releasable Aircraft Database. The FAA page states no licence terms.
- Canadian aircraft: Transport Canada, Canadian Civil Aircraft Register, under the Open Government Licence. The app must show: "Contains data provided by the Government of Canada", must not suggest endorsement, and must not use government logos. Owner data is never imported.

All sample tracks in `samples/` are **synthetic** (generated around Springbank, CYBW).
No real ForeFlight or Garmin Pilot file from one of our pilots has been tested yet. The KML reader is checked against the structure of published ForeFlight track-log exports (sample `cybw-cyqf-foreflight.kml`: start/end markers, nanosecond times, accuracy arrays).

## Run it

Needs Node 22+, and Docker for the backend tests.

```sh
npm install
npm test                 # pipeline and ADS-B tests; backend tests skip without a local Supabase
npm run typecheck
npm run db:start         # local Supabase in Docker (first run downloads images)
npm test                 # now the backend tests run too
npm run process -- samples/*.gpx samples/*.kml          # summary per file
npm run process -- path/to/your-flight.gpx              # try your own file
npm run debug-map -- samples/cybw-circuits.gpx samples/cybw-cyqf.gpx
open debug/map.html      # macOS; on Windows: start debug/map.html
npm run samples          # regenerate the synthetic samples
npm run db:stop
```

The debug map loads OpenStreetMap tiles for the background, so it needs internet.

## Layout

```
packages/core/     shared TypeScript rules: parse, validate, hex, dedupe, ADS-B compare, config
  src/config.ts    every tunable game value (one place)
packages/server/   worker: processes uploads, ADS-B checks, deletions (Node, talks to Postgres and Storage)
supabase/          local config and SQL migrations (schema, row-level security, storage policies)
scripts/           sample generator, CLI, debug map
samples/           synthetic test tracks; samples/real/ for pilot-supplied files
```

The core package has no Node-only dependencies so the same code can run on the
server and on the phone.

## License

Copyright (c) 2026 Morgan Cohen. All rights reserved. This code is not open source; see [LICENSE](LICENSE).
