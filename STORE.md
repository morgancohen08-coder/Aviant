# Getting Aviant into the App Store and Google Play

The app side is ready for review. What's left needs Morgan's accounts and money. Facts below were checked on 2026-12-13, with sources at the end. Store rules change, so recheck before submitting.

## What it costs

- **Apple Developer Program:** 99 USD per membership year. There's no monthly option. Morgan has declined it for now. Until then, `npm run try:ios` works with a free Apple ID.
- **Google Play:** a one-time 25 USD registration fee. New personal accounts must run a closed test with **at least 12 testers, opted in for 14 days in a row**, before publishing to production.
- **Expo (EAS) builds:** the free tier has limited build minutes. Check expo.dev pricing.

## Before submitting

1. **Name and IDs.** `apps/mobile/brand.json`: name, slug, scheme, `bundleId`, plus `supportEmail` (support@aviant.fly), `privacyPolicyUrl` and `termsUrl` (aviant.fly/privacy and /terms). The app shows the support email and links in Profile › About. Until they're set it says "Support contact: coming before launch", and Apple requires published contact details (guideline 1.2).
2. **Privacy policy and terms pages.** `apps/mobile/public/privacy.html` and `terms.html`, served at https://aviant.fly/privacy and /terms. Update them when the privacy answers below change.
3. **Cloud.** Follow [DEPLOY.md](DEPLOY.md) and confirm that `npm run cloud:check` says Ready. Review needs the back end switched on.
4. **Demo account for Apple's reviewers** (guideline 2.1). Make a pilot account and upload two or three real flights to it, so the maps, boards and reveal have something to show. Put the email and password in App Review notes. Also attach a sample GPX and explain how to import it: Files › Share › Aviant.
5. **Real-device check.** Nobody has run these on a real device yet:
   - ForeFlight Send To › Open in…
   - the share extension
   - story sharing to Instagram
   - the native map in dark mode
   - iPad rotation

   Apple rejects apps that crash, so test them on a phone first.
6. **Push on the store app (Morgan, for the app switch).** The website already pushes new messages and follow requests once it's on the Home Screen (Web Push, see [ADD-TO-HOME-SCREEN.md](ADD-TO-HOME-SCREEN.md)), and that replaces the in-app message banner that was parked here. The store app adds native push beside it without changing the server's design: implement `apps/mobile/src/lib/push.ts` with `expo-notifications` (ask permission, get the Expo push token, call `register_push_device('expo', token)`; the Feed prompt and Settings › Notifications then appear on their own), add an `expo` sender next to the `web` one in `packages/server/src/push.ts` (Expo's push API; APNs key and Firebase set up in EAS), and route a tapped notification's `url` with Expo Router. `push_devices`, the queue and the message text (`push_payload`) already handle both kinds. Pilots who installed the website keep their web subscription until they turn it off. Push stays opt-in, social only (never about flights or scores) and off with one switch (principle 2); decide with Morgan whether to hold pushes while a recording is running. Native push needs its line in the privacy answers below (already in the privacy policy).

## Build and submit (iOS)

From `apps/mobile`, using Expo's documented commands:

```
npx eas-cli@latest login
npx eas-cli@latest build --platform ios --profile production
npx eas-cli@latest submit --platform ios
```

The first submit asks for your Apple ID. The build appears in TestFlight after processing; then submit it for review in App Store Connect. For unattended runs, put the app's `ascAppId` in `eas.json` › `submit.production.ios`, plus an App Store Connect API key.

Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` as EAS environment variables for the production profile. Never set `LOCAL_TEST_BUILD` or `EXPO_PUBLIC_ALL_SEASONS_OPEN`.

Already set in `app.config.ts`:

- iPad support, all orientations, light and dark mode.
- GPX and KML document types.
- The share extension (via expo-sharing).
- `ITSAppUsesNonExemptEncryption: false`. The app only uses standard HTTPS. Confirm the export-compliance answer in App Store Connect.

## Apple App Privacy answers ("nutrition label")

None of these are used for tracking, and nothing is shared with data brokers. There are no ads, no analytics SDKs and no crash reporter. If one is added later, these answers change.

| Apple data type | What it is in Aviant | Linked to the user | Purpose |
| --- | --- | --- | --- |
| Contact Info › Email Address | sign-in | Yes | App Functionality |
| Contact Info › Name | the display name, which may be a real name | Yes | App Functionality |
| Location › Precise Location | positions inside uploaded track files, and flights recorded by Record my flights automatically (off by default) | Yes | App Functionality |
| User Content › Gameplay Content | hexes, airports, scores, emblem, club | Yes | App Functionality |
| User Content › Photos or Videos | photos the pilot adds to a flight post (shrunk, camera data removed; seen only by followers) | Yes | App Functionality |
| User Content › Other User Content | track files, optional registration, post captions, messages between pilots (text, stickers, photos; direct and group chats; private nicknames), reports the user sends | Yes | App Functionality |
| Identifiers › User ID | account ID | Yes | App Functionality |

Push notification tokens (Settings › Notifications, off by default) aren't one of Apple's data types; the privacy policy names them and the push services that deliver them.

The app reads the phone's GPS only when the pilot turns on Settings › Record my flights automatically (off by default). Then iOS asks for location "Always" and Android for "Allow all the time"; only recordings that look like a flight leave the phone, so the declaration above covers it.

Background location (auto-record) needs, at submission:
- **App Store:** the "Location updates" background mode is set by the expo-location plugin. In App Review notes, say: background location records flights for a pilot game; off by default; drives are discarded on the phone; nothing is shown while flying. Apple checks that the permission text explains this (it's in `app.config.ts`).
- **Google Play:** the background location declaration in Play Console (Policy › App content › Sensitive permissions), with a short video of turning the switch on in Settings and a flight appearing after landing. Android also shows a quiet, ongoing "Ready to record flights" notification while the switch is on; the system requires it for background location.

## Review guidelines this build is made for

- **1.2 User-generated content** (display names, club names, flight posts with photos and captions, and messages). Built and tested:
  - Names are filtered by a word list that `npm run moderate -- add-term <word>` extends.
  - Pilots can report a pilot or club, and block a pilot, from any board row.
  - Every post has a ••• menu to report the post or block its pilot; your own posts can be edited or deleted there. Captions go through the same word filter. A post that three pilots report is hidden until the operator runs `npm run moderate -- remove-post <id>` or `restore-post <id>`.
  - Messages go only between pilots who follow each other (accounts are private by default, so following needs the other pilot's approval). Groups are only of friends (mutual follows) and anyone can leave. Chat photos are re-encoded on the phone (no EXIF/GPS) and visible only to current members. Holding a received message reports it (the report keeps the text, or names the photo or sticker); the conversation's ••• menu blocks the pilot, which ends the conversation for both. Messages use the same word filter. The operator removes a reported message with `npm run moderate -- remove-message <id>`.
  - Blocked pilots are listed in Profile, where they can be unblocked.
  - The operator handles reports with `npm run moderate -- reports`, then `rename-pilot`, `rename-club` or `suspend`.
  - Published contact info comes from brand.json: support@aviant.fly, aviant.fly/privacy and aviant.fly/terms.
  - **Someone must read reports promptly.** Apple expects "timely responses".
- **5.1.1(v) Account deletion.** Profile › Delete account removes the pilot, every flight and every file. This is tested end to end.
- **4.8 Login services.** The app has only its own email sign-in, with no Google or Facebook login, so Sign in with Apple isn't required. If a social login is added, Sign in with Apple, or an equivalent, becomes required.
- **Not navigation.** The listing and the app say it's a game, not for navigation, with nothing to do in the cockpit.

## Store listing draft

Apple's limits are: name 30 characters, subtitle 30, keywords 100, promotional text 170. Check them in App Store Connect.

- **Subtitle:** Paint the map with your flights
- **Keywords:** pilot,aviation,flight log,GA,general aviation,ForeFlight,airports,hex,map,club,flying,territory
- **Promotional text:** Every flight paints the map. Land, upload your track, and watch new hexes, airports and crowns appear. Made for pilots, after the flight.
- **Description:**

  Aviant turns the flying you already do into a map you own.

  After you land, send your track from ForeFlight (Send To › Open in… › Aviant) or upload a GPX or KML file. Watch your route draw itself, new hexes light up and airports get stamped in your passport.

  • Your personal map: every hex you've ever flown, forever.
  • Airport passport: collect every field you land at.
  • Ranked and club maps: opt in to compete with pilots at your home airport, monthly and fairly. More hours don't automatically win.
  • Regions and crowns: hold an area longest this week to take the crown.
  • Your emblem, milestones and story cards to share your best months.

  Private by default: your tracks and tail number are never shown to anyone. Aviant is a game only. It is not for navigation and is not an official logbook. There is nothing to do in the cockpit.

  Contains data provided by the Government of Canada. Airport data from OurAirports.

- **Screenshots:** capture them from a real build at the sizes App Store Connect asks for. The browser screenshots in `app-screens/v2` show the layouts but aren't the right sizes.

## Google Play

- Build with `npx eas-cli@latest build --platform android --profile production`. Submit with `npx eas-cli@latest submit --platform android`. Check Expo's Android submit page first: Google has required the very first upload to be done by hand in Play Console (not verified for 2026).
- **Data safety form:** collected data as in the Apple table above. Data is encrypted in transit, users can request deletion in the app, and nothing is shared with third parties. The Flightradar24 check sends only the registration and times, and gets positions back.
- **Closed test:** 12 or more testers for 14 days in a row, if the account is personal.

## Sources

- Apple App Privacy details: https://developer.apple.com/app-store/app-privacy-details/
- App Review Guidelines (1.2, 2.1, 4.8, 5.1.1): https://developer.apple.com/app-store/review/guidelines/
- Account deletion: https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion
- Expo, submit to the App Store: https://docs.expo.dev/submit/ios.md
- Google Play registration fee: https://support.google.com/googleplay/android-developer/answer/6112435
- Google Play testing requirements: https://support.google.com/googleplay/android-developer/answer/14151465
