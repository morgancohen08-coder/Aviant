import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// brand.json's links must point at the static pages the web app serves (Cloudflare Pages serves /privacy for privacy.html).
const root = join(import.meta.dirname, '..', '..', '..');
const brand = JSON.parse(readFileSync(join(root, 'apps/mobile/brand.json'), 'utf8')) as { supportEmail: string; privacyPolicyUrl: string; termsUrl: string };
const page = (url: string) => join(root, 'apps/mobile/public', `${new URL(url).pathname.slice(1)}.html`);

describe('privacy policy and terms', () => {
  it('brand.json has a support email and https links on the app domain', () => {
    expect(brand.supportEmail).toMatch(/^support@aviant\.fly$/);
    for (const url of [brand.privacyPolicyUrl, brand.termsUrl]) expect(url).toMatch(/^https:\/\/aviant\.fly\/\w+$/);
  });

  it('each link has a page in the web app', () => {
    for (const url of [brand.privacyPolicyUrl, brand.termsUrl]) expect(existsSync(page(url))).toBe(true);
  });

  it('the privacy policy says where data is stored and processed and names the support email', () => {
    const html = readFileSync(page(brand.privacyPolicyUrl), 'utf8');
    expect(html).toContain('stored in Canada and processed in the United States');
    expect(html).toContain(`mailto:${brand.supportEmail}`);
  });

  it('the terms carry the Government of Canada attribution and say it is a game only', () => {
    const html = readFileSync(page(brand.termsUrl), 'utf8');
    expect(html).toContain('Contains data provided by the Government of Canada');
    expect(html).toContain('not for navigation');
  });
});
