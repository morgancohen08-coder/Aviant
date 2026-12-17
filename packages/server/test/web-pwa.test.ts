/**
 * The installable website (Add to Home Screen): manifest, icons, iPhone launch
 * screens and service worker in apps/mobile/public, and the page template that
 * links them. Web only: the native app uses none of these files.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const pub = join(import.meta.dirname, '..', '..', '..', 'apps/mobile/public');
const mobile = join(pub, '..');
const read = (f: string) => readFileSync(join(pub, f), 'utf8');
/** Width and height from a PNG's header. */
const pngSize = (f: string) => { const b = readFileSync(join(pub, f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

describe('installable website', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const html = read('index.html');

  it('has a standalone manifest with the Aviant icons, any and maskable', () => {
    expect(manifest).toMatchObject({ name: 'Aviant', short_name: 'Aviant', start_url: '/', scope: '/', display: 'standalone' });
    expect(manifest.theme_color).toMatch(/^#[0-9A-F]{6}$/i);
    for (const icon of manifest.icons) {
      const [w, h] = pngSize(icon.src.slice(1));
      expect(`${w}x${h}`).toBe(icon.sizes);
    }
    expect(manifest.icons.some((i: { purpose: string; sizes: string }) => i.purpose === 'maskable' && i.sizes === '512x512')).toBe(true);
    expect(manifest.icons.some((i: { purpose: string; sizes: string }) => i.purpose === 'any' && i.sizes === '192x192')).toBe(true);
  });

  it('has a manifest per icon colour, the same app with that colour\'s icons', () => {
    const colours = JSON.parse(readFileSync(join(mobile, 'app-icons.json'), 'utf8')) as { id: string }[];
    for (const { id } of colours.slice(1)) {
      const m = JSON.parse(read(`manifest-${id}.webmanifest`));
      expect({ ...m, icons: undefined }).toEqual({ ...manifest, icons: undefined });
      expect(m.icons.length).toBeGreaterThanOrEqual(3);
      for (const icon of m.icons) {
        expect(icon.src).toContain(id);
        const [w, h] = pngSize(icon.src.slice(1));
        expect(`${w}x${h}`).toBe(icon.sizes);
      }
      expect(pngSize(`icons/apple-touch-icon-${id}.png`)).toEqual([180, 180]);
    }
  });

  it('links the manifest, Apple icon and iOS full-screen tags', () => {
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('%WEB_TITLE%');
    expect(pngSize('icons/apple-touch-icon.png')).toEqual([180, 180]);
  });

  it('shows the mark until the app takes over, sized like the launch screens, and never sticks', () => {
    // LaunchReveal.web.tsx plays the opening on this markup (32 % of the short side, like launch.ts).
    expect(html).toContain('<div id="launch" aria-hidden="true">');
    expect(html).toContain('--s: 32vmin;');
    expect(html.match(/class="side"/g)).toHaveLength(6);
    expect(html.match(/class="rim"/g)).toHaveLength(6);
    expect(html).toContain('class="cell-mark"');
    expect(html).toContain('class="arrow"');
    expect(html).toContain('!window.__aviantLaunch');
    const reveal = readFileSync(join(mobile, 'src/components/LaunchReveal.web.tsx'), 'utf8');
    expect(reveal).toContain('window.__aviantLaunch = true');
    expect(reveal).toContain('el.remove()');
    expect(readFileSync(join(mobile, 'src/lib/launch.ts'), 'utf8')).toContain('Math.min(W, H) * 0.32');
  });

  it('has a launch screen for every iPhone size in web-splash.json, each the right size', () => {
    const sizes = JSON.parse(readFileSync(join(mobile, 'web-splash.json'), 'utf8')) as { w: number; h: number; dpr: number }[];
    const links = [...html.matchAll(/rel="apple-touch-startup-image" href="\/([^"]+)" media="([^"]+)"/g)];
    expect(links).toHaveLength(sizes.length);
    for (const { w, h, dpr } of sizes) {
      const file = `icons/splash-${w * dpr}x${h * dpr}.png`;
      const link = links.find((l) => l[1] === file);
      expect(link?.[2]).toBe(`(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`);
      expect(pngSize(file)).toEqual([w * dpr, h * dpr]);
    }
  });

  it('has a service worker that shows pushes and is never cached', () => {
    const sw = read('sw.js');
    expect(() => new Function(sw)).not.toThrow();
    expect(sw).toContain("addEventListener('push'");
    expect(sw).toContain("addEventListener('notificationclick'");
    // No fetch handler: nothing is cached, so deploys show at once.
    expect(sw).not.toContain("addEventListener('fetch'");
    expect(read('_headers')).toMatch(/\/sw\.js\n\s+Cache-Control: no-cache/);
    expect(existsSync(join(pub, 'icons/icon-192.png'))).toBe(true);
  });
});
