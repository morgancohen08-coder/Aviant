import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { airportClimbCheck, parseCcar, classFromRegister, groundStops, nearestAirport, normalizeRegistration, parseCsv, parseFaaAcftRef, parseFaaMaster, parseOurAirports, processTrackFile } from '../src/index.ts';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'samples');
const text = (p: string) => readFileSync(join(SAMPLES, p), 'utf8');
const run = (name: string) => processTrackFile(readFileSync(join(SAMPLES, name)), { now: Date.parse('2026-12-12T00:00:00Z') }).track;
const airports = parseOurAirports(text('airports/ourairports-alberta.csv'));

describe('CSV', () => {
  it('handles quotes, doubled quotes, commas and CRLF', () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
  });
});

describe('OurAirports import', () => {
  it('keeps airports and seaplane bases, drops heliports and closed fields', () => {
    expect(airports.length).toBeGreaterThan(50);
    expect(new Set(airports.map((a) => a.type))).not.toContain('heliport');
    expect(new Set(airports.map((a) => a.type))).not.toContain('closed');
    const cybw = airports.find((a) => a.ident === 'CYBW')!;
    expect(cybw.name).toMatch(/Springbank/);
    expect(cybw.elevationFt).toBe(3940);
  });
});

describe('airport visits', () => {
  it('finds the departure and landing airports of a cross-country', () => {
    const stops = groundStops(run('cybw-cyqf.gpx'));
    expect(stops.map((s) => s.kind)).toEqual(['departure', 'landing']);
    expect(stops.map((s) => nearestAirport(s, airports)?.ident)).toEqual(['CYBW', 'CYQF']);
  });

  it('counts circuits as one airport (touch-and-goes are not stops)', () => {
    const stops = groundStops(run('cybw-circuits.gpx'));
    expect(new Set(stops.map((s) => nearestAirport(s, airports)?.ident))).toEqual(new Set(['CYBW']));
    expect(stops.every((s) => s.kind !== 'stop')).toBe(true);
  });

  it('ignores points more than 2 NM from any airport', () => {
    expect(nearestAirport({ lat: 51.6, lon: -114.9 }, airports)).toBeNull();
  });
});

describe('aircraft register', () => {
  it('normalizes registrations', () => {
    expect(normalizeRegistration('cgabc')).toBe('C-GABC');
    expect(normalizeRegistration('C-GABC')).toBe('C-GABC');
    expect(normalizeRegistration(' n172ts ')).toBe('N172TS');
  });

  it('reads the FAA layout and keeps no owner details', () => {
    const refs = parseFaaAcftRef(text('registry/faa/ACFTREF.txt'));
    const rows = parseFaaMaster(text('registry/faa/MASTER.txt'), refs);
    const by = Object.fromEntries(rows.map((r) => [r.registration, r]));
    expect(by['N172TS']).toMatchObject({ make: 'CESSNA', model: '172S', engineType: 'reciprocating', cruiseKtas: 122, aircraftClass: 'trainer' });
    expect(by['N12PCT']!.aircraftClass).toBe('turboprop');
    expect(by['N58BT']!.aircraftClass).toBe('high_performance'); // twin piston, no speed listed
    expect(by['N22TST']!.aircraftClass).toBe('high_performance'); // no speed listed, but SR22T is a known model
    expect(by['N525JT']!.aircraftClass).toBeNull(); // jet: not a game class
    expect(by['N44RT']).toBeUndefined(); // helicopter: fixed-wing only
    expect(JSON.stringify(rows)).not.toMatch(/PLACEHOLDER|TESTVILLE/);
  });

  it('classes by published cruise speed', () => {
    expect(classFromRegister('reciprocating', 1, 124)).toBe('trainer');
    expect(classFromRegister('reciprocating', 1, 213)).toBe('high_performance');
    expect(classFromRegister('turboprop', 1, null)).toBe('turboprop');
    expect(classFromRegister('turbofan', 2, 400)).toBeNull();
  });
});

describe('Canadian register (Transport Canada CCAR)', () => {
  const rows = parseCcar(readFileSync(join(SAMPLES, 'registry/tc/carscurr.txt'), 'latin1'));
  const by = Object.fromEntries(rows.map((r) => [r.registration, r]));
  it('keeps registered aeroplanes only', () => {
    expect(Object.keys(by).sort()).toEqual(['C-FSRT', 'C-GJET', 'C-GPCX', 'C-GTRN', 'C-ITWN', 'CF-AAC']);
  });
  it('classes by engine, engine count and known models (the register has no speeds)', () => {
    expect(by['C-GPCX']!.aircraftClass).toBe('turboprop');
    expect(by['C-ITWN']!.aircraftClass).toBe('high_performance'); // twin piston
    expect(by['C-FSRT']!.aircraftClass).toBe('high_performance'); // SR22T, from modelClasses
    expect(by['C-GTRN']!.aircraftClass).toBeNull(); // single piston, no speed: claim and track decide
    expect(by['C-GJET']!.aircraftClass).toBeNull(); // jet
  });
});

describe('ground-travel check against airport elevation', () => {
  const elev = (ident: string) => airports.find((a) => a.ident === ident)!.elevationFt;
  const check = (file: string) => {
    const t = run(file);
    const stops = groundStops(t);
    const dep = stops.find((s) => s.kind === 'departure'), arr = stops.find((s) => s.kind === 'landing');
    return airportClimbCheck(t, dep ? nearestAirport(dep, airports)?.elevationFt ?? null : null, arr ? nearestAirport(arr, airports)?.elevationFt ?? null : null);
  };
  it('passes real-looking flights at both ends', () => {
    for (const f of ['cybw-circuits.gpx', 'cybw-cyqf.gpx', 'fast-piston-cybw-cyqf.gpx', 'turboprop-cybw-cyqf.gpx', 'long-day-cybw-loop.gpx']) {
      expect(check(f), f).toEqual({ departureOk: true, arrivalOk: true });
    }
  });
  it('catches a mountain drive between two airports that the track-only check let through', () => {
    expect(run('mountain-drive-cybw-cyba.gpx').segments.some((s) => s.airborne)).toBe(true);
    expect(elev('CYBA')).toBe(4583);
    expect(check('mountain-drive-cybw-cyba.gpx')).toEqual({ departureOk: false, arrivalOk: false });
  });
});
