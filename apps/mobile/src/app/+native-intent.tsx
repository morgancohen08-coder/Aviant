/**
 * Files sent to Aviant from other apps land here first (native only).
 *
 * - "Open in…" / "Copy to Aviant" (ForeFlight's Send To > Open KML in…, Files,
 *   Mail): iOS opens the app with a file:// URL to a copy of the track.
 * - The share sheet (iOS share extension, Android "Share"): expo-sharing opens
 *   the app with a URL whose host is "expo-sharing".
 *
 * Both go to the import screen. This must never throw.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (/^file:\/\//i.test(path) || /\.(gpx|kml|kmz|igc|csv)$/i.test(path)) return `/import?uri=${encodeURIComponent(path)}`;
    if (/^[a-z][a-z0-9+.-]*:\/\/expo-sharing/i.test(path)) return '/import?shared=1';
    return path;
  } catch {
    return '/';
  }
}
