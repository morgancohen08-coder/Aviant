/**
 * The opening on the website: index.html's #launch (the mark over a cover with a
 * hex hole) stays up while the app loads; once it's ready and the page has
 * settled, the arrow climbs out of frame and the hole grows to show the app.
 *
 * Played with the Web Animations API on transforms and opacity only, so the
 * browser runs it on the compositor: it stays smooth even if the app is still
 * busy (map, data) while it plays. The hole grows by sliding each half-plane
 * outward, never by scaling a picture up, so its edges stay sharp.
 * Reduce motion (the app's switch or the browser's): a short fade.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { colors, scheme } from '../theme';
import { getSettings } from '../lib/settings';
import { ARROW_MS, CROUCH_MS, HOLD_MS, launchGeometry, STILL_FADE_MS, waitForQuiet, ZOOM_DELAY_MS, ZOOM_MS, zoomAt } from '../lib/launch';

declare global { interface Window { __aviantLaunch?: boolean } }

const STEPS = 30;
const EASE_IN_CUBIC = 'cubic-bezier(0.32, 0, 0.67, 0)';

function tones() {
  return scheme === 'dark' ? { top: '#7FA6FF', bottom: '#3D6FFF', cell: '#2E4A99' } : { top: '#0F46E0', bottom: '#4F86FF', cell: '#9DBBFF' };
}

function play(el: HTMLElement): Promise<void> {
  el.style.pointerEvents = 'none';
  const still = getSettings().reduceMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (still) {
    return el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: STILL_FADE_MS, easing: 'ease-out', fill: 'forwards' }).finished.then(() => {});
  }
  const W = window.innerWidth;
  const H = window.innerHeight;
  const g = launchGeometry(W, H);
  const L = 3 * Math.max(W, H); // --L: 300vmax
  const zoom = { duration: ZOOM_MS, delay: ZOOM_DELAY_MS, easing: 'linear', fill: 'forwards' } as const;
  const steps = Array.from({ length: STEPS + 1 }, (_, i) => zoomAt(i / STEPS, g.maxScale));
  const anims: Animation[] = [];

  el.querySelectorAll<HTMLElement>('.side').forEach((side) => {
    const a = side.style.getPropertyValue('--a');
    anims.push(side.animate(steps.map((z) => ({ transform: `rotate(${a}) translateX(${g.apothem * z + L / 2 - 0.5}px)` })), zoom));
  });
  el.querySelectorAll<HTMLElement>('.rim').forEach((rim) => {
    const a = rim.style.getPropertyValue('--a');
    anims.push(rim.animate(steps.map((z) => ({ transform: `rotate(${a}) translateX(${g.apothem * z - 1.5}px) scaleY(${z})` })), zoom));
  });
  const cell = el.querySelector<SVGElement>('.cell-mark');
  if (cell) anims.push(cell.animate([{ opacity: 1 }, { opacity: 0, offset: 0.18 }, { opacity: 0 }], zoom));
  const arrow = el.querySelector<SVGElement>('.arrow');
  if (arrow) {
    anims.push(arrow.animate([
      { transform: 'translateY(0) scaleY(1)', easing: 'ease-out' },
      { transform: `translateY(${g.s * 0.05}px) scaleY(0.94)`, offset: CROUCH_MS / ARROW_MS, easing: EASE_IN_CUBIC },
      { transform: `translateY(${-(H / 2 + g.s)}px) scaleY(1.25)` },
    ], { duration: ARROW_MS, fill: 'forwards' }));
  }
  // The app behind comes forward a little as the hole opens.
  const root = document.getElementById('root');
  const app = root?.animate([{ transform: 'scale(0.92)' }, { transform: 'scale(1)' }], {
    duration: ZOOM_MS, delay: ZOOM_DELAY_MS, easing: 'cubic-bezier(0.45, 0, 0.55, 1)', fill: 'backwards',
  });
  if (root) root.style.transformOrigin = `${g.cx}px ${g.cy}px`;
  return Promise.all([...anims, ...(app ? [app] : [])].map((x) => x.finished)).then(() => {
    // Leave the app untransformed once it's done (fixed-position screens rely on it).
    app?.cancel();
    if (root) root.style.transformOrigin = '';
  });
}

export default function LaunchReveal({ ready, children }: { ready: boolean; children: ReactNode }) {
  const started = useRef(false);

  // The app is up: keep the cover until ready, in the app's own light or dark.
  useEffect(() => {
    window.__aviantLaunch = true;
    const el = document.getElementById('launch');
    if (!el) return;
    const t = tones();
    el.style.setProperty('--bg', colors.bg);
    el.style.setProperty('--cell', t.cell);
    el.style.setProperty('--top', t.top);
    el.style.setProperty('--bottom', t.bottom);
  }, []);

  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const el = document.getElementById('launch');
    if (!el) return;
    const begin = performance.now();
    // Let the first screen render and the page settle, so the whole animation plays smoothly.
    Promise.all([waitForQuiet(), document.fonts?.ready.catch(() => {})])
      .then(() => new Promise((r) => setTimeout(r, Math.max(0, HOLD_MS - (performance.now() - begin)))))
      .then(() => play(el))
      .catch(() => {})
      .finally(() => el.remove());
  }, [ready]);

  return <>{children}</>;
}
