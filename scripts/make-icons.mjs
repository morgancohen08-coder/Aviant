/**
 * Draws Aviant's app icons from SVG (original artwork): a blue inverted V that
 * reads as an "A" (a climb-out), with one claimed hex under its peak.
 * Writes light, dark and tinted iOS icons, Android adaptive layers, splash and favicon.
 *
 *   node scripts/make-icons.mjs apps/mobile/assets
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const out = process.argv[2] ?? 'apps/mobile/assets';
const { readFileSync, mkdirSync, writeFileSync } = await import('node:fs');
const choices = JSON.parse(readFileSync(new URL('../apps/mobile/app-icons.json', import.meta.url), 'utf8'));

const hex = (cx, cy, r) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 180 * (60 * i - 90); return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
const grid = (stroke, opacity) => { let s = ''; const r = 64, w = Math.sqrt(3) * r; for (let row = -1; row < 12; row++) for (let col = -1; col < 10; col++) { const x = col * w + (row % 2 ? w / 2 : 0), y = row * r * 1.5; s += `<polygon points="${hex(x, y, r - 3)}" fill="none" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="3"/>`; } return s; };

// The mark, drawn in a 1024 box; scale shrinks it toward the centre (Android safe zone).
const mark = ({ top, bottom, cell, scale = 1 }) => `
  <defs><linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>
  <g transform="translate(512 512) scale(${scale}) translate(-512 -512)">
    <polygon points="${hex(512, 655, 88)}" fill="${cell}"/>
    <polyline points="250,800 512,262 774,800" fill="none" stroke="url(#v)" stroke-width="148" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`;

const LIGHT = { bg: '#FFFFFF', grid: ['#1A5CFF', 0.06], top: '#0F46E0', bottom: '#4F86FF', cell: '#9DBBFF' };
const DARK = { bg: '#0B1020', grid: ['#6E9BFF', 0.08], top: '#7FA6FF', bottom: '#3D6FFF', cell: '#2E4A99' };
const full = (t) => `<rect width="1024" height="1024" fill="${t.bg}"/>${grid(...t.grid)}${mark(t)}`;

const files = {
  'icon.png': [1024, full(LIGHT)],
  'ios-dark.png': [1024, full(DARK)],
  // Tinted: iOS colours a greyscale image; white mark on black.
  'ios-tinted.png': [1024, `<rect width="1024" height="1024" fill="#000"/>${mark({ top: '#FFFFFF', bottom: '#D8D8D8', cell: '#7A7A7A' })}`],
  'splash-icon.png': [1024, mark({ ...LIGHT, scale: 0.9 })],
  'android-icon-foreground.png': [512, mark({ ...LIGHT, scale: 0.6 })],
  'android-icon-background.png': [512, `<rect width="1024" height="1024" fill="#FFFFFF"/>${grid(...LIGHT.grid)}`],
  'android-icon-monochrome.png': [512, mark({ top: '#000', bottom: '#000', cell: '#000', scale: 0.6 })],
  'favicon.png': [48, full(LIGHT)],
};
// Website installed with Add to Home Screen (a PWA): manifest icons, the Apple
// touch icon (opaque: iOS fills transparency with black) and iPhone launch screens.
// They live in the web build's public folder, beside the static pages.
const web = '../public/icons';
mkdirSync(`${out}/${web}`, { recursive: true });
Object.assign(files, {
  [`${web}/icon-192.png`]: [192, full(LIGHT)],
  [`${web}/icon-512.png`]: [512, full(LIGHT)],
  // Maskable: Android crops to a circle or squircle, so the mark keeps to the middle 80 %.
  [`${web}/maskable-512.png`]: [512, `<rect width="1024" height="1024" fill="${LIGHT.bg}"/>${grid(...LIGHT.grid)}${mark({ ...LIGHT, scale: 0.72 })}`],
  [`${web}/apple-touch-icon.png`]: [180, full(LIGHT)],
});
const webOpaque = ['icon-192', 'icon-512', 'maskable-512', 'apple-touch-icon'].map((n) => `${web}/${n}.png`);
// Launch screens (iOS shows one only if its size matches the phone exactly): portrait,
// the mark centred on white. Sizes come from web-splash.json, which public/index.html must match
// (web-pwa.test.ts checks).
const WEB_SPLASH = JSON.parse(readFileSync(new URL('../apps/mobile/web-splash.json', import.meta.url), 'utf8'));
const splashFiles = [];
for (const { w, h, dpr } of WEB_SPLASH) {
  const W = w * dpr, H = h * dpr, s = Math.min(W, H) * 0.32;
  const name = `${web}/splash-${W}x${H}.png`;
  splashFiles.push([name, W, H, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${LIGHT.bg}"/><svg x="${(W - s) / 2}" y="${(H - s) / 2}" width="${s}" height="${s}" viewBox="0 0 1024 1024">${mark(LIGHT)}</svg></svg>`]);
}

// Icon colours a pilot can choose in Settings (expo-alternate-app-icons), plus small previews for the app.
mkdirSync(`${out}/app-icons`, { recursive: true });
const opaque = new Set(['icon.png', 'ios-dark.png', 'ios-tinted.png', 'favicon.png', ...webOpaque]);
for (const c of choices) {
  const t = { bg: c.bg, grid: [c.grid, c.bg === '#FFFFFF' || c.bg.startsWith('#F') ? 0.06 : 0.08], top: c.top, bottom: c.bottom, cell: c.cell };
  files[`app-icons/${c.id}.png`] = [1024, full(t)];
  files[`app-icons/${c.id}-preview.png`] = [120, full(t)];
  files[`app-icons/${c.id}-foreground.png`] = [512, mark({ ...t, scale: 0.6 })];
  // The website can't switch its icon once installed: the colour picked in Safari
  // is the Apple touch icon Add to Home Screen takes (lib/appIcon.web.ts).
  // Since iOS 17.4 Safari takes a web app's Home Screen icon from the manifest
  // when one is linked, so each colour also gets its own icons and manifest.
  files[`${web}/apple-touch-icon-${c.id}.png`] = [180, full(t)];
  if (c.id !== choices[0].id) { files[`${web}/icon-${c.id}-192.png`] = [192, full(t)]; files[`${web}/icon-${c.id}-512.png`] = [512, full(t)]; }
  for (const n of [`app-icons/${c.id}.png`, `app-icons/${c.id}-preview.png`, `${web}/apple-touch-icon-${c.id}.png`, `${web}/icon-${c.id}-192.png`, `${web}/icon-${c.id}-512.png`]) opaque.add(n);
}

// One manifest per icon colour (manifest-<id>.webmanifest), the same app in every
// way but its icons; the default manifest.webmanifest is the first colour's.
{
  const base = JSON.parse(readFileSync(`${out}/../public/manifest.webmanifest`, 'utf8'));
  for (const c of choices.slice(1)) {
    const m = { ...base, icons: [
      { src: `/icons/apple-touch-icon-${c.id}.png`, sizes: '180x180', type: 'image/png', purpose: 'any' },
      { src: `/icons/icon-${c.id}-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `/icons/icon-${c.id}-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
    ] };
    writeFileSync(`${out}/../public/manifest-${c.id}.webmanifest`, JSON.stringify(m, null, 2) + '\n');
  }
}

const b = await chromium.launch();
for (const [name, [px, body]] of Object.entries(files)) {
  const p = await b.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
  await p.setContent(`<html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 1024 1024">${body}</svg></body></html>`);
  await p.screenshot({ path: `${out}/${name}`, omitBackground: !opaque.has(name) });
  await p.close();
}
for (const [name, W, H, svg] of splashFiles) {
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await p.setContent(`<html><body style="margin:0">${svg}</body></html>`);
  await p.screenshot({ path: `${out}/${name}` });
  await p.close();
}
await b.close();
console.log(`Icons written to ${out}`);
