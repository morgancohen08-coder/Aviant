import { gameConfig } from './config.ts';
import { parseCsv } from './csv.ts';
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
export function classFromRegister(engineType: string, engines: number | null, cruiseKtas: number | null, model = ''): AircraftClass | null {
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
  const known = gameConfig.modelClasses.find((m) => new RegExp(m.model, 'i').test(model.trim()));
  return known ? known.class : null;
}

// FAA Releasable Aircraft Database, ardata.pdf: TYPE ENGINE codes.
const FAA_ENGINE: Record<string, string> = {
  '0': 'none', '1': 'reciprocating', '2': 'turboprop', '3': 'turboshaft', '4': 'turbojet', '5': 'turbofan',
  '6': 'ramjet', '7': '2-cycle', '8': '4-cycle', '9': 'unknown', '10': 'electric', '11': 'rotary',
};

/**
 * The FAA files are plain comma-delimited text with no quoting (ardata.pdf),
 * and MASTER.txt is ~200 MB, so read them line by line and pick out only the
 * columns we need, instead of building an object per row.
 */
function* faaRows(text: string, wanted: string[]): Generator<string[]> {
  let pos = 0;
  const next = (): string | null => {
    if (pos >= text.length) return null;
    let end = text.indexOf('\n', pos);
    if (end < 0) end = text.length;
    const line = text.slice(pos, end).replace(/\r$/, '');
    pos = end + 1;
    return line;
  };
  const header = next();
  if (header == null) return;
  const cols = header.replace(/^\uFEFF/, '').split(',').map((h) => h.trim());
  const idx = wanted.map((w) => cols.indexOf(w));
  if (idx.some((i) => i < 0)) throw new Error(`FAA file is missing columns: ${wanted.filter((_, k) => idx[k]! < 0).join(', ')}`);
  for (let line = next(); line != null; line = next()) {
    if (!line.trim()) continue;
    const f = line.split(',');
    yield idx.map((i) => (f[i] ?? '').trim());
  }
}

export interface FaaRef { code: string; make: string; model: string; typeAircraft: string; engineType: string; engines: number | null; cruiseKtas: number | null }

/** ACFTREF.txt: aircraft reference by manufacturer/model/series code. */
export function parseFaaAcftRef(text: string): Map<string, FaaRef> {
  const out = new Map<string, FaaRef>();
  for (const [code, make, model, typeAircraft, typeEng, noEng, speed] of faaRows(text, ['CODE', 'MFR', 'MODEL', 'TYPE-ACFT', 'TYPE-ENG', 'NO-ENG', 'SPEED'])) {
    if (!code) continue;
    const mph = Number(speed);
    out.set(code, {
      code,
      make: make!,
      model: model!,
      typeAircraft: typeAircraft!,
      engineType: FAA_ENGINE[typeEng!.replace(/^0+(?=\d)/, '')] ?? 'unknown',
      engines: noEng ? Number(noEng) : null,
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
  for (const [n, code] of faaRows(text, ['N-NUMBER', 'MFR MDL CODE'])) {
    const ref = refs.get(code!);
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
      aircraftClass: classFromRegister(ref.engineType, ref.engines, ref.cruiseKtas, ref.model),
      source: 'faa',
    });
  }
  return out;
}

// Transport Canada CCAR, carslayout.txt: carscurr.txt has no header row; the
// columns below are 0-based positions of the 47 fields it lists.
const CCAR = { mark: 46, make: 3, model: 4, category: 10, engine: 15, engines: 17, status: 38, columns: 47 } as const;
const CCAR_ENGINE: Record<string, string> = {
  'Piston': 'reciprocating', 'Turbo Prop': 'turboprop', 'Turbo Fan': 'turbofan', 'Turbo Jet': 'turbojet',
  'Turbo Shaft': 'turboshaft', 'Electric': 'electric',
};

/**
 * carscurr.txt (aircraft details only; the owner file is never read).
 * Registered aeroplanes only. Data provided by the Government of Canada under
 * the Open Government Licence; attribution is required in the app.
 */
export function parseCcar(text: string): RegistryAircraft[] {
  const out: RegistryAircraft[] = [];
  for (const f of parseCsv(text)) {
    if (f.length !== CCAR.columns) continue; // blank and "N rows selected." lines
    if (f[CCAR.status]!.trim() !== 'Registered' || f[CCAR.category]!.trim() !== 'Aeroplane') continue;
    const mark = f[CCAR.mark]!.trim().toUpperCase();
    if (!/^[A-Z]{3,4}$/.test(mark)) continue;
    const engineType = CCAR_ENGINE[f[CCAR.engine]!.trim()] ?? 'unknown';
    const engines = Number(f[CCAR.engines]) || null;
    const model = f[CCAR.model]!.trim();
    out.push({
      registration: mark.length === 4 ? `C-${mark}` : `CF-${mark}`,
      country: 'CA',
      make: f[CCAR.make]!.trim(),
      model,
      engineType,
      engines,
      cruiseKtas: null,
      aircraftClass: classFromRegister(engineType, engines, null, model),
      source: 'tc-ccar',
    });
  }
  return out;
}
