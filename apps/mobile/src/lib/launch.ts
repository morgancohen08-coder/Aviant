/**
 * Shared timing and geometry for the opening animation (components/LaunchReveal*.tsx).
 */

/** Shortest time the mark shows once the app is ready. */
export const HOLD_MS = 160;
export const ARROW_MS = 520;
export const CROUCH_MS = 100;
export const ZOOM_DELAY_MS = 160;
export const ZOOM_MS = 640;
export const STILL_FADE_MS = 180;

/**
 * Resolves once the app has settled: a run of smooth frames in a row (no long
 * task in between), so the animation starts on a quiet thread and plays in full.
 * Gives up after `maxMs` and plays anyway.
 */
export function waitForQuiet({ frames = 8, frameMs = 26, maxMs = 2000 } = {}): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    let last = start;
    let streak = 0;
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      streak = dt <= frameMs ? streak + 1 : 0;
      if (streak >= frames || now - start > maxMs) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/** The mark's cell, in the 1024 box the icons are drawn in (scripts/make-icons.mjs). */
export const CELL = { x: 512, y: 655, r: 88 };

/** Where the cell sits on a W×H screen with the mark at 32 % of the short side, centred. */
export function launchGeometry(W: number, H: number) {
  const s = Math.min(W, H) * 0.32;
  const k = s / 1024;
  const cx = W / 2 + (CELL.x - 512) * k;
  const cy = H / 2 + (CELL.y - 512) * k;
  const R = CELL.r * k;
  const apothem = R * Math.cos(Math.PI / 6);
  const far = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy));
  return { s, cx, cy, R, apothem, far, maxScale: (far / apothem) * 1.08 };
}

/** Ease in-out, then an exponential zoom, so equal steps of time feel like equal steps forward. */
export function zoomAt(p: number, maxScale: number) {
  const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  return Math.pow(maxScale, e);
}
