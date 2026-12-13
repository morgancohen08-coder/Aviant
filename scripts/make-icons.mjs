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
const { readFileSync, mkdirSync } = await import('node:fs');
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
// Icon colours a pilot can choose in Settings (expo-alternate-app-icons), plus small previews for the app.
mkdirSync(`${out}/app-icons`, { recursive: true });
const opaque = new Set(['icon.png', 'ios-dark.png', 'ios-tinted.png', 'favicon.png']);
for (const c of choices) {
  const t = { bg: c.bg, grid: [c.grid, c.bg === '#FFFFFF' || c.bg.startsWith('#F') ? 0.06 : 0.08], top: c.top, bottom: c.bottom, cell: c.cell };
  files[`app-icons/${c.id}.png`] = [1024, full(t)];
  files[`app-icons/${c.id}-preview.png`] = [120, full(t)];
  files[`app-icons/${c.id}-foreground.png`] = [512, mark({ ...t, scale: 0.6 })];
  opaque.add(`app-icons/${c.id}.png`); opaque.add(`app-icons/${c.id}-preview.png`);
}

const b = await chromium.launch();
for (const [name, [px, body]] of Object.entries(files)) {
  const p = await b.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
  await p.setContent(`<html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 1024 1024">${body}</svg></body></html>`);
  await p.screenshot({ path: `${out}/${name}`, omitBackground: !opaque.has(name) });
  await p.close();
}
await b.close();
console.log(`Icons written to ${out}`);
