/**
 * French (Quebec) and Spanish (US): every piece of English the app can show
 * has a translation, and each translation keeps the same {placeholders}.
 *
 * English is the key (`t('Save')`). This collects every literal passed to
 * t(), tn() and N_() in apps/mobile/src, plus the names core produces
 * (milestones, titles, rewards, shop items, stickers, aircraft classes), the
 * challenge titles and the messages our SQL raises, and checks both
 * dictionaries. It also fails on dictionary entries nothing uses any more.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COLOURS, FRAMES, gameConfig, milestones, SHOP_ITEMS, STICKERS, TITLES } from '@airspace/core';
import { fr } from '../../../apps/mobile/src/lib/i18n/fr.ts';
import { es } from '../../../apps/mobile/src/lib/i18n/es.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const src = join(root, 'apps/mobile/src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return p.endsWith('i18n') ? [] : files(p);
    return /\.tsx?$/.test(f) ? [p] : [];
  });
}

/** A JS string literal at the start of `s`: its value and length, or null. */
function literal(s: string): { value: string; end: number } | null {
  const m = s.match(/^(['"])((?:\\.|(?!\1)[^\\\n])*)\1/);
  if (!m) return null;
  return { value: m[2]!.replace(/\\(['"\\])/g, '$1'), end: m[0].length };
}

/** Every literal passed straight to t('…'), N_('…') or as tn(n, '…', '…')'s two forms. */
function keysIn(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/(?<![\w.])(tn|t|N_)\(\s*/g)) {
    let rest = code.slice(m.index! + m[0].length);
    if (m[1] === 'tn') {
      // Skip the count: up to the first comma outside brackets.
      let depth = 0, i = 0;
      for (; i < rest.length; i++) {
        const c = rest[i]!;
        if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) depth--;
        else if (c === ',' && depth === 0) break;
      }
      rest = rest.slice(i + 1).trimStart();
      for (let k = 0; k < 2; k++) {
        const l = literal(rest);
        if (!l) break;
        out.push(l.value);
        rest = rest.slice(l.end).replace(/^\s*,\s*/, '');
      }
    } else {
      const l = literal(rest);
      if (l) out.push(l.value);
    }
  }
  return out;
}

const codeKeys = new Set(files(src).flatMap((f) => keysIn(readFileSync(f, 'utf8'))));

const migrations = readdirSync(join(root, 'supabase/migrations')).map((f) => readFileSync(join(root, 'supabase/migrations', f), 'utf8')).join('\n');
const challengeTitles = [...migrations.matchAll(/^\s*\('[^']+', '\w+', \d+, \d+, '((?:[^']|'')+)'\)/gm)].map((m) => m[1]!.replace(/''/g, "'"));
const icons = (JSON.parse(readFileSync(join(root, 'apps/mobile/app-icons.json'), 'utf8')) as { name: string }[] | { icons: { name: string }[] });
const iconNames = (Array.isArray(icons) ? icons : icons.icons).map((i) => i.name);

const coreKeys = new Set<string>([
  ...milestones({ flights: 0, hexes: 0, airports: 0, months_flown: 0, km: 0, takeovers: 0, regions: 0, crew_flights: 0, in_club: false }).map((m) => m.title),
  ...TITLES.map((x) => x.label), ...FRAMES.map((x) => x.label), ...COLOURS.map((x) => x.label),
  ...SHOP_ITEMS.map((x) => x.label), ...STICKERS.map((x) => x.label),
  ...Object.values(gameConfig.aircraftClasses).map((c) => c.label),
  ...challengeTitles, ...iconNames,
]);

const all = new Set([...codeKeys, ...coreKeys]);
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe.each([['French', fr], ['Spanish', es]] as const)('%s', (_name, dict) => {
  it('translates everything the app shows', () => {
    expect(all.size).toBeGreaterThan(600);
    expect([...all].filter((k) => !(k in dict))).toEqual([]);
  });

  it('keeps the same {placeholders}', () => {
    expect(Object.entries(dict).filter(([en, x]) => holes(en).join() !== holes(x).join()).map(([en]) => en)).toEqual([]);
  });

  it('has no empty or leftover entries', () => {
    expect(Object.entries(dict).filter(([, x]) => !x.trim()).map(([en]) => en)).toEqual([]);
    expect(Object.keys(dict).filter((k) => !all.has(k))).toEqual([]);
  });
});

describe('i18n sources', () => {
  it('finds the challenge titles and every fixed SQL error message is listed for translation', () => {
    expect(challengeTitles).toContain('Upload a flight');
    const listed = readFileSync(join(src, 'lib/serverText.ts'), 'utf8');
    const raised = [...migrations.matchAll(/raise exception '((?:[^']|'')*)'/g)].map((m) => m[1]!.replace(/''/g, "'"))
      // Internal checks pilots never see, and the ones rebuilt with a number.
      .filter((m) => /^[A-Z]/.test(m) && !m.includes('%') && !/^(Unknown|Decision must|Only (admins|reviewers)|That flight is not held)/.test(m));
    expect([...new Set(raised)].filter((m) => !listed.includes(m.replace(/'/g, "\\'")))).toEqual([]);
  });

  it('marks the core track errors for translation', () => {
    const listed = readFileSync(join(src, 'lib/trackErrors.ts'), 'utf8');
    const core = ['parse/index.ts', 'validate.ts'].map((f) => readFileSync(join(root, 'packages/core/src', f), 'utf8')).join('\n');
    const fixed = [...core.matchAll(/new TrackError\('\w+', '((?:[^'\\]|\\.)*)'\)/g)].map((m) => m[1]!);
    expect(fixed.length).toBeGreaterThan(10);
    expect(fixed.filter((m) => !listed.includes(m))).toEqual([]);
  });
});
