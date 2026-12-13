# See the real phone app on your Mac or iPhone (free)

**Easiest way to see it on your iPhone:** `npm run try:phone` (see TRY-IT.md, "Play on your iPhone"). You don't need Xcode or Expo Go, just Safari.
The Expo Go app from the App Store can't open this app: it only supports an older Expo version (SDK 54) and ours is SDK 58.
The steps below build the true native app and need Xcode.

The browser version (TRY-IT.md) is the same app, but this shows the real iPhone screens.
You don't need the paid Apple Developer Program or an Expo account. Everything builds on your Mac with Xcode, which is free.

Two options:
- **iOS Simulator:** an iPhone on your Mac's screen. No Apple account needed. Start here.
- **Your own iPhone:** uses your normal Apple ID (free). The app stops opening after 7 days, then you run one command to reinstall it.

## Before you start (once)

1. Get the browser version working first (TRY-IT.md). This uses the same folder.
2. Install **Xcode** from the Mac App Store (it's large: allow 30 to 60 minutes).
3. Open Xcode once and accept the licence. Then:
   - **Xcode > Settings > Components**: under iOS, click **Get** to download the iOS Simulator.
   - **Xcode > Settings > Locations**: in **Command Line Tools**, pick the newest version.
4. If you downloaded a new ZIP of the code, run `npm install` in the new folder.

## Option 1: iOS Simulator

1. In one Terminal window, start the game server as usual and leave it open:
   ```
   npm run try
   ```
2. Open a **second** Terminal window, go to the same folder (`cd `, then drag the folder in, then Enter), and run:
   ```
   npm run try:ios
   ```
3. The first build takes 5 to 15 minutes. If it asks to install CocoaPods, say yes.
   The Simulator then opens with the app, as **Aviant**.
4. To upload a flight in the Simulator, drag a GPX file from Finder onto the Simulator window, and save it to **Files** if it asks.
   Then in the app, choose **Flights > Choose track file** and pick it.

Next time, you only need steps 1 and 2. Builds after the first are much faster.

## Option 2: your own iPhone (free Apple ID)

1. In Xcode, open **Settings > Accounts**, click **+**, and sign in with your Apple ID.
   It shows up as a **Personal Team**. That's the free option.
2. On the iPhone, turn on **Settings > Privacy & Security > Developer Mode** and restart when asked.
   (If you don't see it, plug the phone in and open Xcode once; it appears after that.)
3. Connect the iPhone to the Mac with a cable, unlock it, and tap **Trust** if it asks.
   Put the Mac and the iPhone on the **same Wi-Fi**.
4. Window 1: `npm run try` (leave it open).
5. Window 2:
   ```
   npm run try:ios -- --device
   ```
   Pick your iPhone from the list. If it asks for a development team, pick your **Personal Team**.
   If the Mac asks whether to accept incoming network connections, choose **Allow**.
6. The first time, the iPhone may refuse to open the app. Go to **Settings > General > VPN & Device Management**, tap your Apple ID, and tap **Trust**.

**Limits with a free Apple ID** (Apple's rules): the app stops opening after **7 days**. Run step 5 again to reinstall it; your flights stay on the Mac.
The phone only works while the Mac is running `npm run try` on the same Wi-Fi.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "Xcode isn't installed or set up" | Do "Before you start", steps 2 and 3. |
| "The local game server isn't running" | Run `npm run try` in another window first and leave it open. |
| Xcode says the bundle identifier isn't available | Run `IOS_BUNDLE_ID=app.aviant.yourname npm run try:ios -- --device` (any unique name). |
| The app opens but can't sign in or upload (on iPhone) | Check the Mac and the iPhone are on the same Wi-Fi, and that you clicked Allow on the Mac. |
| Anything else | Copy what Terminal shows and send it to me. |

**Not tested yet:** I don't have a Mac, so I couldn't run Xcode, the Simulator or a real iPhone build.
I checked that the iOS project generates correctly (app name, map plugin and network settings), and the same screens pass the browser tests.
The map is the part most likely to need a fix on first run.
