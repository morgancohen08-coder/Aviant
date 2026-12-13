import { describe, expect, it } from 'vitest';
import { clubReplay, gameConfig, rankedReplay, type Touch } from '../src/index.ts';

const T = (pilot: string, at: string, opts: Partial<Touch> = {}): Touch => ({ pilot, cell: 'h1', at: Date.parse(at), flight: `${pilot}-${at}`, ...opts });

describe('ranked map: last pilot to fly a hex owns it', () => {
  it('goes by when the hex was flown, not upload order', () => {
    const changes = rankedReplay([T('B', '2026-11-20T12:00:00Z'), T('A', '2026-11-10T12:00:00Z')], false);
    expect(changes.map((c) => c.holder)).toEqual(['A', 'B']);
  });

  it('can limit a hex to one change of hands per Zulu day (off by default: plain last-touch)', () => {
    expect(gameConfig.ranked.changeHandsOncePerDay).toBe(false);
    const touches = [T('A', '2026-11-30T09:00:00Z'), T('B', '2026-11-30T15:00:00Z'), T('B', '2026-12-01T00:30:00Z')];
    expect(rankedReplay(touches, true).map((c) => [c.holder, new Date(c.at).toISOString()])).toEqual([
      ['A', '2026-11-30T09:00:00.000Z'],
      ['B', '2026-12-01T00:30:00.000Z'],
    ]);
    expect(rankedReplay(touches, false).map((c) => c.holder)).toEqual(['A', 'B']);
  });

  it('records no change when the holder flies it again', () => {
    expect(rankedReplay([T('A', '2026-11-01T10:00:00Z'), T('A', '2026-11-02T10:00:00Z')])).toHaveLength(1);
  });
});

describe('club map: armor', () => {
  const club = (team: string, pilot: string, at: string, flight?: string) => T(pilot, at, { team, flight: flight ?? `${pilot}-${at}` });

  it("needs as many rival pilots as there is armor, then flips straight to 1 (never 0)", () => {
    const a = [club('A', 'a1', '2026-11-01T10:00:00Z'), club('A', 'a2', '2026-11-01T11:00:00Z')];
    expect(clubReplay(a)[0]).toMatchObject({ team: 'A', armor: 2 });
    const oneRival = clubReplay([...a, club('B', 'b1', '2026-11-02T10:00:00Z')]);
    expect(oneRival[0]).toMatchObject({ team: 'A', armor: 1 });
    const twoRivals = clubReplay([...a, club('B', 'b1', '2026-11-02T10:00:00Z'), club('B', 'b2', '2026-11-02T11:00:00Z')]);
    expect(twoRivals[0]).toMatchObject({ team: 'B', armor: 1 });
  });

  it('caps armor so no club builds a fortress', () => {
    const many = Array.from({ length: 12 }, (_, i) => club('A', `a${i}`, `2026-11-0${1 + (i % 9)}T1${i % 10}:00:00Z`));
    expect(clubReplay(many)[0]!.armor).toBe(gameConfig.clubs.maxArmor);
  });

  it('counts club pilots sharing one aircraft once', () => {
    const shared = [club('A', 'pic', '2026-11-01T10:00:00Z', 'F1'), club('A', 'crew', '2026-11-01T10:00:00Z', 'F1')];
    expect(clubReplay(shared)[0]!.armor).toBe(1);
  });

  it('ignores pilots on no club', () => {
    expect(clubReplay([T('solo', '2026-11-01T10:00:00Z')])).toEqual([]);
  });
});
