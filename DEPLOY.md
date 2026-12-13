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
   npx supabase db push
   ```

   `db push` applies every file in `supabase/migrations/`. Those files also create the private `tracks` bucket.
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

The worker image is `Dockerfile` at the repository root. It was built and run here against the local database, and it started with "Worker started (no ADS-B provider configured)".

```
docker build -t aviant-worker .
docker run -d --restart unless-stopped \
  -e DATABASE_URL=... -e SUPABASE_URL=... -e SUPABASE_SERVICE_ROLE_KEY=... \
  -e FR24_API_TOKEN=...   # optional
  aviant-worker
```

Any host that keeps one container running will do. Choose a Canadian region if the host offers one. Request-driven "serverless" hosts that shut down between web requests won't work, because the worker loops and polls the job table. One small instance is enough for the beta. Running two is safe, since each job is locked while it is worked on.

On start-up the worker syncs the regions from `packages/core/src/config.ts`. It never sets testing mode, so clubs count from the next Monday, as production should.

## 3. Flightradar24 (optional)

Set `FR24_API_TOKEN` on the worker host. Nothing else is needed. Without it, flights are scored as usual and ADS-B checks are skipped.

The adapter is `packages/server/src/fr24.ts`. Its endpoints and headers come from Flightradar24's own SDKs, and it is tested against a stand-in. It has never been called with a real token. When you have a token, upload one real flight that has a registration and check the result on the flight.

Two things are unverified: the registration format FR24 expects, and the altitude unit. Altitude isn't used, because the comparison is horizontal only.

Each check uses API credits: one flight-summary call, plus one track call for each matching flight, up to 5. Check your plan's credit cost in the FR24 portal. We store only pass, fail or no data and the reason, never their positions.

## 4. The app

Set these when building, for example as EAS environment variables:

| Name | Value |
| --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | the project URL |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the publishable or anon key (public) |
| `EXPO_PUBLIC_MAP_STYLE_URL` | optional; defaults to OpenFreeMap Liberty |
| `EXPO_PUBLIC_MAP_STYLE_URL_DARK` | optional dark style; the default URL is unverified, and the map falls back to light |

Never set `LOCAL_TEST_BUILD` or `EXPO_PUBLIC_ALL_SEASONS_OPEN` for a store build. Store submission steps are in [STORE.md](STORE.md).
