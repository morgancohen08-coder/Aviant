import { createRequire } from 'node:module';
const require = createRequire('/home/user/airspace/package.json');
const { chromium } = require('playwright');
const out = process.argv[2];
const plane = 'M12 1.5 L13.4 8.6 L21.5 12.4 V14.2 L13.4 12.4 L13 18.2 L15.6 20.2 V21.6 L12 20.6 L8.4 21.6 V20.2 L11 18.2 L10.6 12.4 L2.5 14.2 V12.4 L10.6 8.6 Z';
// Hexagon (pointy top) around centre c with radius r.
const hex = (cx, cy, r) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 180 * (60 * i - 90); return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
// Faint hex grid in the background.
const grid = () => { let s = ''; const r = 70, w = Math.sqrt(3) * r; for (let row = -1; row < 10; row++) for (let col = -1; col < 9; col++) { const x = col * w + (row % 2 ? w / 2 : 0), y = row * r * 1.5; s += `<polygon points="${hex(x, y, r - 4)}" fill="none" stroke="#FFFFFF" stroke-opacity="0.07" stroke-width="3"/>`; } return s; };
const bg = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2A1B6B"/><stop offset="0.38" stop-color="#6A3CFF"/><stop offset="0.75" stop-color="#FF3D7F"/><stop offset="1" stop-color="#FF8A3D"/></linearGradient></defs><rect width="1024" height="1024" fill="url(#g)"/>${grid()}`;
// Mark: a bright hex "claimed" tile with the plane, plus two smaller neighbouring tiles.
const mark = (ink = '#FFFFFF', tile = '#FFB400', scale = 1) => `<g transform="translate(512 512) scale(${scale}) translate(-512 -512)">
  <polygon points="${hex(512, 520, 300)}" fill="${tile}" stroke="${ink}" stroke-width="22" stroke-linejoin="round"/>
  <g transform="translate(512 520) rotate(40) translate(-216 -216) scale(18)"><path d="${plane}" fill="#1A1240"/></g>
</g>`;
const svgs = {
  'icon.png': [1024, `${bg}${mark()}`],
  'splash-icon.png': [1024, `${mark('#FFFFFF', '#FFB400', 0.9)}`],
  'android-icon-foreground.png': [1024, `${mark('#FFFFFF', '#FFB400', 0.62)}`],
  'android-icon-background.png': [1024, `${bg}`],
  'android-icon-monochrome.png': [1024, `<g transform="translate(512 512) scale(0.62) translate(-512 -512)"><polygon points="${hex(512, 520, 300)}" fill="#000"/></g>`],
  'favicon.png': [1024, `${bg}${mark()}`],
};
const sizes = { 'favicon.png': 48, 'android-icon-foreground.png': 512, 'android-icon-background.png': 512, 'android-icon-monochrome.png': 512 };
const b = await chromium.launch();
for (const [name, [vb, body]] of Object.entries(svgs)) {
  const px = sizes[name] ?? 1024;
  const p = await b.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
  await p.setContent(`<html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${vb} ${vb}">${body}</svg></body></html>`);
  await p.screenshot({ path: `${out}/${name}`, omitBackground: name !== 'icon.png' });
  await p.close();
}
await b.close();
