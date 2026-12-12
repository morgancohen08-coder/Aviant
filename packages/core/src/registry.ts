import { gameConfig } from './config.ts';
import { parseCsvObjects } from './csv.ts';
import type { AircraftClass } from './scoring.ts';

const MPH_TO_KT = 0.868976;

/** Upper-case, no spaces; Canadian marks keep their dash (C-GABC), US marks start with N. */
export function normalizeRegistration(reg: string): string {
  const r = reg.toUpperCase().replace(/\s+/g, '');
  if (/^C[FGI][A-Z]{3}$/.test(r)) return `C-${r.slice(1)}`;
  return r;
}

export interface RegistryAircraft {
  registration: string;
  country: 'US' | 'CA';
  make: string;
  model: string;
  engineType: string;
  engines: number | null;
  cruiseKtas: number | null;
  /** Null when the class can't be told from the register (jets, unknown piston speed). */
  aircraftClass: AircraftClass | null;
  source: string;
}

/**
 * Class from register data: turboprop engine → turboprop; piston or electric
 * → by published cruise speed against the class boundaries. Multi-engine
 * pistons with no speed are high-performance. Jets and anything unknown → null
 * (the pilot's claim and the track speed decide).
 */
export function classFromRegister(engineType: string, engines: number | null, cruiseKtas: number | null): AircraftClass | null {
  const c = gameConfig.aircraftClasses;
  const piston = ['reciprocating', 'electric', 'rotary', '2-cycle', '4-cycle'].includes(engineType);
  if (engineType === 'turboprop') return 'turboprop';
  if (!piston) return null;
  if (cruiseKtas && cruiseKtas > 0) {
    if (cruiseKtas <= c.trainer.maxCruiseKtas) return 'trainer';
    if (cruiseKtas <= c.high_performance.maxCruiseKtas) return 'high_performance';
    return 'turboprop';
  }
  if (engines && engines >= 2) return 'high_performance';
  return null;
}

// FAA Releasable Aircraft Database, ardata.pdf: TYPE ENGINE codes.
const FAA_ENGINE: Record<string, string> = {
  '0': 'none', '1': 'reciprocating', '2': 'turboprop', '3': 'turboshaft', '4': 'turbojet', '5': 'turbofan',
  '6': 'ramjet', '7': '2-cycle', '8': '4-cycle', '9': 'unknown', '10': 'electric', '11': 'rotary',
};

export interface FaaRef { code: string; make: string; model: string; typeAircraft: string; engineType: string; engines: number | null; cruiseKtas: number | null }

/** ACFTREF.txt: aircraft reference by manufacturer/model/series code. */
export function parseFaaAcftRef(text: string): Map<string, FaaRef> {
  const out = new Map<string, FaaRef>();
  for (const r of parseCsvObjects(text)) {
    const code = r['CODE'];
    if (!code) continue;
    const mph = Number(r['SPEED']);
    out.set(code, {
      code,
      make: r['MFR'] ?? '',
      model: r['MODEL'] ?? '',
      typeAircraft: r['TYPE-ACFT'] ?? '',
      engineType: FAA_ENGINE[(r['TYPE-ENG'] ?? '').replace(/^0+(?=\d)/, '')] ?? 'unknown',
      engines: r['NO-ENG'] ? Number(r['NO-ENG']) : null,
      cruiseKtas: Number.isFinite(mph) && mph > 0 ? Math.round(mph * MPH_TO_KT) : null,
    });
  }
  return out;
}

/**
 * MASTER.txt joined to ACFTREF: one row per US registration. Only the
 * aircraft's make, model, engine and speed are kept; registrant names and
 * addresses are never read into our data.
 */
export function parseFaaMaster(text: string, refs: Map<string, FaaRef>): RegistryAircraft[] {
  const out: RegistryAircraft[] = [];
  for (const r of parseCsvObjects(text)) {
    const n = r['N-NUMBER'];
    const ref = refs.get(r['MFR MDL CODE'] ?? '');
    if (!n || !ref) continue;
    // Fixed-wing only (4 single engine, 5 multi engine).
    if (!['4', '5'].includes(ref.typeAircraft)) continue;
    out.push({
      registration: `N${n}`,
      country: 'US',
      make: ref.make,
      model: ref.model,
      engineType: ref.engineType,
      engines: ref.engines,
      cruiseKtas: ref.cruiseKtas,
      aircraftClass: classFromRegister(ref.engineType, ref.engines, ref.cruiseKtas),
      source: 'faa',
    });
  }
  return out;
}
