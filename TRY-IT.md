# Try Aviant on your computer

This runs the whole game on your own computer: the database, the scoring and the app in your web browser.
Nothing goes to the internet except map tiles and a one-time airport list download. You don't need an Expo, Supabase or Apple account.

It takes about 20 minutes the first time, mostly waiting for downloads. After that, starting it takes under a minute.

## 1. Install two programs (once)

1. **Node.js**: go to https://nodejs.org, download the **LTS** version (22 or newer), and install it.
2. **Docker Desktop**: go to https://www.docker.com/products/docker-desktop/, download it for your computer, and install it.
   Open it once and wait until the bottom-left corner says **Engine running**.
   Docker's page says Docker Desktop is free for personal use. If more than one person at a business will use it, check their pricing page.

## 2. Get the code (once)

1. Open https://github.com/morgancohen08-coder/airspace (sign in to GitHub).
2. Click the green **Code** button, then **Download ZIP**.
3. Unzip it somewhere easy, such as your Desktop. You'll get a folder called `airspace-main`.

## 3. Start it

1. Open **Terminal** (Mac: press Cmd+Space, type *Terminal*, press Enter. Windows: open *PowerShell*).
2. Type `cd ` (with a space after it), drag the `airspace-main` folder into the window, and press Enter.
3. The first time only, type this and press Enter. It takes a few minutes:
   ```
   npm install
   ```
4. Every time, type this and press Enter:
   ```
   npm run try
   ```
   The first run downloads the database (a few minutes), loads about 18,800 Canadian and US airports, and builds the app.
   When it's ready, your browser opens at **http://127.0.0.1:8099**. If it doesn't, copy that address into your browser.

Leave the Terminal window open while you play. Each upload shows up there as it's scored.

## 4. Play

- **Sign up** with any email and password. It doesn't send any email, and everything stays on your computer.
- **One account per pilot.** To try your friends' flights, sign out (Profile tab) and sign up again as each friend, so each one gets their own map and their own spot on the boards.
- On **Profile**, set a display name and home airport (e.g. CYBW), and turn on **Show me on the competitive map and boards**, then tap **Save**.
- On **Flights**, choose a GPX or KML file exported after the flight (ForeFlight, Garmin Pilot, SkyDemon, CloudAhoy and so on).
  When it's scored, the post-flight reveal opens by itself.
  KMZ, CSV and IGC files aren't supported yet; the app says so. If an app only offers those, send me one and I'll add it.
- The **Boards** tab opens on this month; use **‹ Previous month** for older flights.
- **My map** has three views: **Personal** (every hex you've flown), **Ranked** (who owns each hex this month) and **Club**. Ranked and Club open on this month; use **‹** for older flights. Clubs are on **Profile**; in this testing version members count straight away (the real game counts them from the next Monday).

**Testing mode:** in this local version every month's boards stay open, so older flights still score.
In the real game a month closes three days after it ends.

## Play on your iPhone (nothing to install on the phone)

1. Put your Mac and your iPhone on the **same Wi-Fi**.
2. On the Mac, instead of `npm run try`, run:
   ```
   npm run try:phone
   ```
3. Under **ON YOUR PHONE**, Terminal shows a QR code and an address like `http://192.168.1.23:8099/`. Point the iPhone's **Camera** at the code and tap the link, or type that address into Safari.
   Never use the `127.0.0.1` address on the phone: it means "this device", so the phone looks for the app on itself.
4. If the Mac asks whether to accept incoming network connections, choose **Allow**.
5. Optional: tap **Share > Add to Home Screen** for an app icon.

**Still nothing loads?** Some Wi-Fi networks keep devices from seeing each other (guest, office, school and many apartment networks), or the Mac's firewall is blocking it. Press **Ctrl+C** and run this instead:
```
npm run try:tunnel
```
It prints a QR code for an `https://….trycloudflare.com` link that works on any network, including mobile data. It uses Cloudflare's free Quick Tunnel (no account; the first run downloads Cloudflare's `cloudflared` program). Anyone with the link can open the app while the window is open, so only share it with testers. The link changes every time.

To upload from the phone, save the GPX or KML to the **Files** app first (AirDrop it, or save it from email), then choose it in the app.
This is the same app as the real one, running in Safari. Anyone on the same Wi-Fi who knows the address could open it, so use it at home, not on public Wi-Fi.

## Stop, restart, start fresh

- **Stop:** press **Ctrl+C** in the Terminal window. Your accounts and flights are kept.
- **Start again later:** open Docker Desktop, then `npm run try` in the same folder.
- **Wipe everything and start fresh:** `npm run try:reset`
- **Shut the database down completely** (frees memory): `npm run try:stop`

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "Docker isn't running" | Open Docker Desktop, wait for **Engine running**, run `npm run try` again. |
| "This needs Node.js 22 or newer" | Install the LTS version from nodejs.org, close and reopen Terminal. |
| Phone says the page can't be opened | Use the QR code or the address under ON YOUR PHONE, not 127.0.0.1. Still stuck: `npm run try:tunnel`. |
| "Port 8099 is busy" | It's already running in another Terminal window. Use that one, or close it. |
| `npm: command not found` | Node.js isn't installed yet, or Terminal was open before you installed it. Reopen Terminal. |
| A flight says "Personal map only: held for review" | The track looks computer-made (perfectly steady speed, no GPS wobble), so it stays off Ranked, Club and the boards. Made-up test files do this; real recordings normally don't. If a real flight does, send me the file. |
| A flight says "Not scored" | The message under it says why, in plain words (for example the recording started after take-off). Send me the file. |

If anything else goes wrong, copy what Terminal shows and send it to me.
