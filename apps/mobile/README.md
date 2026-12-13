# App (Expo)

Working name and IDs live in `brand.json` (name, slug, URL scheme, bundle ID). Change them there.

## Run on the web (no accounts needed)

```sh
npm run db:start                     # from the repo root: local Supabase
cp ../../.env.example .env           # then fill EXPO_PUBLIC_SUPABASE_URL and ..._PUBLISHABLE_KEY
npm run web                          # http://localhost:8081
```

`npm run app:e2e` (repo root) builds the web app and drives it in a browser: sign up, upload, score, map, stamps, boards.

## Run on a phone (development build)

The map uses MapLibre's native module, so Expo Go can't run this app; it needs a development build.
Everything is set up except your Expo login.

The phone also needs a backend it can reach. Two options:
- Same Wi-Fi, no account: set `EXPO_PUBLIC_SUPABASE_URL=http://<your laptop's LAN IP>:54321` while `npm run db:start` runs.
- Hosted: a free Supabase project (Canada Central). Free plan: $0, 500 MB database, 1 GB storage, 2 projects,
  paused after a week without activity; Pro is $25/month (https://supabase.com/pricing, checked 2026-12-13).


1. Create a free account at https://expo.dev/signup.
2. In `apps/mobile`: `npx eas-cli@latest login`, then `npx eas-cli@latest init` (creates the Expo project and prints its ID).
3. Put the ID in your environment as `EAS_PROJECT_ID` (and your Expo username as `EXPO_OWNER`), or let `eas init` write them.
4. Android: `npx eas-cli@latest build --profile development --platform android`, then open the link on the phone to install the APK.
5. iPhone: needs the paid Apple Developer Program ($99 USD/year) for Expo's cloud signing.
   Then `npx eas-cli@latest device:create` (registers your iPhone) and
   `npx eas-cli@latest build --profile development --platform ios`.
6. Start the bundler with `npx expo start --dev-client` and open the app on the phone.

Expo's free plan includes 15 Android and 15 iOS cloud builds a month.

## Map tiles

Default basemap: OpenFreeMap (free, no key, commercial use allowed, OpenStreetMap data, no SLA).
To change provider, set `EXPO_PUBLIC_MAP_STYLE_URL` to a MapLibre style URL from Stadia Maps,
MapTiler or a self-hosted Protomaps file.
