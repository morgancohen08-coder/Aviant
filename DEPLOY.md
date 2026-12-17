# Putting Aviant online

Everything here is ready to run. It needs only accounts that Morgan creates and pays for. Nothing in this guide has been run against a real cloud project yet, because no accounts exist. Each step below says what was tested locally.

You need three things:

1. **Supabase**, for the database, sign-in and private file storage. Choose the **Canada (Central)** region so pilot data stays in Canada.
2. **A host for the worker**, the program that scores flights. It is a container that runs all the time.
3. **Optional: a Flightradar24 API token**, for ADS-B checks.

Secrets go into each service's own settings, never into this repository. `.env.example` lists the names.

## 1. Supabase

1. Create a project at supabase.com in the Canada (Central) region. Keep the database password somewhere safe.
2. From this repository, link the project and push the schema:

   ```
   npx supabase login
   npx supabase link --project-ref <your project ref>
   npx supabase db push --remote
   ```

   `db push` applies every file in `supabase/migrations/`. Newer Supabase CLIs (3.x) push to the local database unless you add `--remote`, so always include it here. After pulling a new version of this repository, run the same command again to apply new migrations. Those files also create the private `tracks` bucket.
3. Get the connection details from the project's **Connect** panel and **API keys** page:
   - `DATABASE_URL`: the Postgres connection string. Use the session pooler or a direct connection, because the worker holds row locks.
   - `SUPABASE_URL`: the project URL.
   - `SUPABASE_SERVICE_ROLE_KEY`: the service role or secret key. **This key is for the worker only. Never put it in the app.**
   - The publishable or anon key, which goes in the app.
4. Load the reference data once. Run these from your Mac with `DATABASE_URL` set:

   ```
   npm run airports                         # downloads OurAirports, Canada and US
   npm run registry:faa <unzipped FAA dir>  # optional, US aircraft types
   npm run registry:tc  <carscurr.txt>      # optional, Canadian aircraft types (never the owner file)
   ```

5. Make yourself a reviewer for held flights. Sign up in the app first, then run:

   ```
   npm run reviewer -- add <your email>
   ```

6. Check the project:

   ```
   DATABASE_URL=... npm run cloud:check
   ```

   This check only reads; it changes nothing. It confirms that every migration is applied, the track bucket is private, airports are loaded, regions are synced, clubs count from the next Monday, row-level security is on everywhere and a reviewer exists. It was tested against the local database.

### Sign-in emails

Hosted Supabase sends a confirmation email on sign-up. Check that setting under Authentication › Sign In / Providers › Email. The link in that email goes to the **Site URL**, and Aviant has no website yet. Pick one of these before inviting testers:

- Turn off email confirmation for the closed beta, or
- Set the Site URL to a simple page that says "You're confirmed, go back to the app".

Before public launch, set up your own email sender (SMTP) under Authentication › Emails. Supabase's built-in sender is meant for testing; check their current limits.

## 2. The worker

### On Fly.io (Morgan's choice)

`fly.toml` at the repository root describes the worker: Ashburn, Virginia (`iad`), one `shared-cpu-1x` machine with 512 MB, always on (there is no web service, so Fly never stops it for being idle), restarted if it exits.

**The worker runs in the US for now.** Fly has no Canadian region left for new machines: Toronto (`yyz`) refuses them as "deprecated" (seen on Morgan's first deploy, 14 Dec 2026) and closes fully in early 2027. The database and track files stay in Supabase's Canada (Central) region, but the worker downloads each track to score it, so tracks are processed in the US. Before real pilots join, either say so in the privacy policy, or move the worker to a host with a Canadian region (the `Dockerfile` runs unchanged on any always-on container host).

1. Install Fly's tool once: `brew install flyctl` (or `curl -L https://fly.io/install.sh | sh`), then close and reopen Terminal.
2. From this folder, run:

   ```
   npm run deploy:worker
   ```

   It logs you in to Fly (a browser opens), creates an app called `aviant-worker-xxxx` the first time (the name is kept in `.fly-app`, which isn't committed), then asks for three values. What you paste never shows on screen, and each value is checked against Supabase before it's stored as a Fly secret:
   - `DATABASE_URL`: in your Supabase project, click **Connect** at the top, choose **Session pooler**, copy the URI and put your database password in place of `[YOUR-PASSWORD]`. Forgot it? **Project Settings › Database › Reset database password**.
   - `SUPABASE_URL`: **Project Settings › Data API › Project URL** (`https://<ref>.supabase.co`).
   - `SUPABASE_SERVICE_ROLE_KEY`: **Project Settings › API Keys**, the **Secret key** (`sb_secret_…`). Never put it in the app.

   It then runs `fly deploy`, which builds the `Dockerfile` on Fly's servers, and waits for "Worker started" in the log. Running it again deploys a new version and asks whether to change the secrets.
3. Watch it work: `fly logs --app <app name from .fly-app>`.

Cost (Fly's pricing page, checked 14 Dec 2026): shared-cpu-1x with 256 MB is listed at 2.19 USD a month and memory at 6 USD per GB per month, so 512 MB should come to about 3.70 USD a month. That figure is our arithmetic, not a price Fly lists. Check the bill after the first month.

`npm run deploy:worker` was tested here with a stand-in for the `fly` command against the local Supabase: the checks, secret import (values never printed), deploy and log steps all ran. It hasn't been run against Fly itself.

### On any other host

The worker image is `Dockerfile` at the repository root. It was built and run here against the local database, and it started with "Worker started (no ADS-B provider configured)".

```
docker build -t aviant-worker .
docker run -d --restart unless-stopped \
  -e DATABASE_URL=... -e SUPABASE_URL=... -e SUPABASE_SERVICE_ROLE_KEY=... \
  -e FR24_API_TOKEN=...   # optional
  -e VAPID_PUBLIC_KEY=... -e VAPID_PRIVATE_KEY=... -e VAPID_SUBJECT=mailto:support@aviant.fly   # optional, push
  aviant-worker
```

Any host that keeps one container running will do. Choose a Canadian region if the host offers one. Request-driven "serverless" hosts that shut down between web requests won't work, because the worker loops and polls the job table. One small instance is enough for the beta. Running two is safe, since each job is locked while it is worked on.

On start-up the worker syncs the regions from `packages/core/src/config.ts`. It never sets testing mode, so clubs count from the next Monday, as production should.

## 3. Flightradar24 (optional)

1. At fr24api.flightradar24.com, log in with a Flightradar24 account and subscribe to **Explorer** (9 USD a month, no commitment; the FR24 terms allow commercial use and derived data on every plan, and forbid only flight-critical use, reselling the raw data and storing it past their limits).
2. Copy the API token from the account page.
3. No Terminal needed: on GitHub, open the repository's Settings › Secrets and variables › Actions › New repository secret, name it `FR24_API_TOKEN` and paste the token. The next deploy (any merge to main) hands it to the worker. Or run `npm run deploy:worker` and answer yes to "Turn on ADS-B checks", which also tests the token with one airport lookup (1 credit). On another host, set `FR24_API_TOKEN` yourself.

The token is on FR24's Key management page (log in at fr24api.flightradar24.com, then Key management › Create token). It's shown once, so paste it straight into GitHub.

Without a token, flights are scored as usual and ADS-B checks are skipped.

Plan limits (FR24 credit overview, read 17 Dec 2026): Explorer 30,000 credits a month (doubled for billing cycles that start by 31 Dec 2026), 10 requests a minute, 30 days of history; Essential (90 USD) 333,000, 30 a minute, 2 years. The worker spaces requests to the plan's rate and doesn't look up flights older than its history (they get "no data"). After upgrading, set `FR24_RATE_PER_MIN` and `FR24_HISTORY_DAYS` (Essential: 30 and 730) as Fly secrets.

Cost: a check is one flight-summary call (2 credits per flight found, 1 if none) plus one track call (40 credits per flight), so about 42 credits, or roughly 700 checks a month on Explorer (1,400 while the credits are doubled). Only flights with a registration are checked. A failing lookup (bad token, credits used up, outage) is retried hourly up to `adsb.maxAttempts` (6) times, then left as an error.

The adapter is `packages/server/src/fr24.ts`. Its endpoints and headers come from Flightradar24's own SDKs, and it is tested against a stand-in. It sends registrations as painted (C-GABC, N12345). Unverified until the first real call: that FR24 matches registrations in that form, and the altitude unit (unused, the comparison is horizontal only). After the token is set, upload one real flight with a registration and check the result on the flight.

Coverage: FR24 sees an aircraft only when it transmits ADS-B (or Mode S for multilateration) within range of a receiver. Most US GA aircraft carry ADS-B Out; in Canada it's required only in higher airspace for now, so many Canadian GA flights will come back "no data". No data never takes anything away: the flight scores as usual. Aircraft whose owners asked FR24 to hide them (for example FAA LADD) also return no data.

We store only pass, fail or no data and the reason, never FR24's positions.

## 3b. Push notifications (optional)

New messages and follow requests can be pushed to the website installed on a phone's Home Screen (pilots turn it on in the app; steps for pilots in [ADD-TO-HOME-SCREEN.md](ADD-TO-HOME-SCREEN.md)). The worker needs a VAPID key pair. `npm run deploy:worker` offers to make one and stores it on Fly as `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (mailto:support@aviant.fly). On another host, make a pair with `npx web-push generate-vapid-keys` and set the same three variables.

On start-up the worker writes the public key to `game_settings.web_push_public_key`, where the app reads it; without keys it removes it and the app shows no notification switch. Keep the keys once set: new keys make every phone subscribe again the next time the app opens. Pushes wait `game_settings.push_delay_seconds` (15) so a pilot reading the chat isn't pushed. The website files (`manifest.webmanifest`, `sw.js`, icons and launch screens in `apps/mobile/public`) deploy with the web app; `_headers` keeps `sw.js` uncached.

Tested here: the web sender against a stand-in push service (encrypted, VAPID-signed), the queue and message text against the local database, and the service worker showing a push in Chromium. Not yet tested: a real push to an iPhone, which needs the keys on Fly and the site on a Home Screen.

## 4. The app

### Try it against your project (before any phone build)

```
npm run cloud:app
```

It asks once for the project's address (the browser link while the project is open works) and the **Publishable key** (Project Settings › API Keys), refuses the Secret key, checks both, builds the web app for your project and serves it on the Mac and the Wi-Fi with a QR code for the phone. It warns if new accounts must confirm their email, which needs a Site URL the beta doesn't have yet: for testing, switch off **Authentication › Sign In / Providers › Email › Confirm email**. Scoring happens on the Fly worker. Run with `-- --change` to enter different values. Tested against the local Supabase.

### Online, updated on every merge (Cloudflare Pages)

`.github/workflows/deploy.yml` runs on every merge to `main` (and from **Actions › Deploy › Run workflow**). In order: it applies new migrations to the Supabase project (`supabase db push --remote=<url>`), deploys the worker to Fly (`aviant-worker-y5u6`), then builds the web app and publishes it to Cloudflare Pages (project `aviant`, created on the first run). The web app lives at **https://aviant.fly** (custom domain on the Pages project) and still at **https://aviant.pages.dev**. The privacy policy and terms are static pages in `apps/mobile/public` (`privacy.html`, `terms.html`), served at **https://aviant.fly/privacy** and **/terms**. Cloudflare Pages' free plan allows commercial use; Vercel's free plan doesn't.

Set-up, once:

1. **Cloudflare account** (free): [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
2. **Cloudflare token**: [API Tokens](https://dash.cloudflare.com/profile/api-tokens) › **Create Token** › **Create Custom Token** › name it `GitHub deploy`, Permissions: **Account**, **Cloudflare Pages**, **Edit** › **Continue to summary** › **Create Token** › copy it.
3. **Five secrets in GitHub**: [repository secrets](https://github.com/morgancohen08-coder/airspace/settings/secrets/actions/new). Add each with **New repository secret**: the name exactly as below, the value pasted, **Add secret**.

   | Name | Value |
   | --- | --- |
   | `SUPABASE_DB_URL` | the same link as the worker's `DATABASE_URL`: Supabase › **Connect** › **Session pooler**, with your database password in place of `[YOUR-PASSWORD]` |
   | `SUPABASE_PUBLISHABLE_KEY` | Project Settings › API Keys › **Publishable key** (`sb_publishable_…`), never the Secret key |
   | `FLY_API_TOKEN` | in Terminal: `fly tokens create deploy -a aviant-worker-y5u6 \| pbcopy` copies it without showing it; then paste |
   | `CLOUDFLARE_API_TOKEN` | the token from step 2 |
   | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard › **Account home** › **⋯** next to your account › **Copy account ID** (not secret, but kept with the others) |

   The project's address is worked out from `SUPABASE_DB_URL`. A step whose secret is missing is skipped with a note, never a failure.
4. **Run it**: [Actions › Deploy](https://github.com/morgancohen08-coder/airspace/actions/workflows/deploy.yml) › **Run workflow**.
5. **Supabase sign-in links**: Authentication › URL Configuration: **Site URL** `https://aviant.fly`, and under Redirect URLs add `https://aviant.fly/**` and `https://aviant.pages.dev/**`. On the web, sign-up asks for the confirmation link to return to the site it came from, so both must be listed. Password reset links use the same list (web: back to the site they came from; from the phone app: the Site URL). Two-step sign-in needs **Authentication › Multi-Factor** › Authenticator app (TOTP) left on (the default, free); phone MFA stays off (paid add-on).
6. **Custom domain**: Workers & Pages › `aviant` › **Custom domains** › **Set up a custom domain** › `aviant.fly` › **Activate domain**. Cloudflare adds the DNS record because the domain is on the same account.
7. **Support email**: the domain's **Email** › **Email Routing** › **Get started**, add the custom address `support` forwarding to your own email, verify that email from the message Cloudflare sends, and let it add its DNS records.

`npm run cloud:app` still works for a copy on the Mac. If a password in `SUPABASE_DB_URL` contains `@`, `:`, `/` or `#`, the migrations step fails to connect: reset the password to letters and numbers (and update the worker's `DATABASE_URL` with `npm run deploy:worker`).

### Phone builds


Set these when building, for example as EAS environment variables:

| Name | Value |
| --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | the project URL |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the publishable or anon key (public) |
| `EXPO_PUBLIC_MAP_STYLE_URL` | optional; defaults to OpenFreeMap Liberty |
| `EXPO_PUBLIC_MAP_STYLE_URL_DARK` | optional dark style; the default URL is unverified, and the map falls back to light |

Never set `LOCAL_TEST_BUILD` or `EXPO_PUBLIC_ALL_SEASONS_OPEN` for a store build. Store submission steps are in [STORE.md](STORE.md).
