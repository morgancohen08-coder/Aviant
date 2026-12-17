/**
 * Pilot aircraft, drawn top-down (nose up) in a 100×100 box: the map avatar
 * (like a vehicle on a driving app's map, but aircraft) and the symbol on the
 * badge. Original drawings, generated from a few measurements per type.
 *
 * - `AircraftArt`: SVG elements. 3D look (gradients for a lit fuselage and
 *   wings, glass canopy, soft highlights) or `flat` in one ink (badges, shadow).
 * - `AircraftAvatar`: the animated avatar: spinning propellers or rotor, a
 *   shadow on the ground that drifts as it floats, turned to the heading.
 *   Everything stops under Reduce motion.
 */
import { useEffect, useId, useRef } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import { Circle, Defs, Ellipse, G, LinearGradient, Line, Path, RadialGradient, Rect, Stop, Svg } from 'react-native-svg';
import type { EmblemGlyph } from '@airspace/core';
import { useStill } from '../lib/motion';
import { N_, t } from '../lib/i18n';

export type AircraftKind =
  | 'plane' | 'twin' | 'floatplane' | 'helicopter' | 'ultralight' | 'motorglider'
  | 'jet' | 'fighter' | 'bizjet' | 'cargo' | 'airliner' | 'trijet' | 'quadjet' | 'turboprop' | 'quadprop'
  | 'biplane' | 'glider' | 'bushplane' | 'gyroplane' | 'balloon';

// The aircraft drawn here and the symbols core and the database accept must match:
// adding one in only one place fails the typecheck.
type CoreAircraft = Exclude<EmblemGlyph, 'initials'>;
const sameAircraftLists: [CoreAircraft] extends [AircraftKind] ? ([AircraftKind] extends [CoreAircraft] ? true : never) : never = true;
void sameAircraftLists;

/** The avatar for an emblem: its aircraft, or the single engine for initials. */
export const avatarKind = (e: { glyph: string }): AircraftKind => (e.glyph === 'initials' ? 'plane' : (e.glyph as AircraftKind));

/** Names shown in the emblem editor and shop. */
export const AIRCRAFT_NAMES: Record<AircraftKind, string> = {
  plane: N_('Single engine'), twin: N_('Twin engine'), floatplane: N_('Seaplane'), helicopter: N_('Helicopter'), ultralight: N_('Ultralight'), motorglider: N_('Motor glider'),
  jet: N_('Delta-wing fighter'), fighter: N_('Twin-tail fighter'), bizjet: N_('Business jet'), cargo: N_('Cargo jet'),
  airliner: N_('Twin-jet airliner'), trijet: N_('Tri-jet airliner'), quadjet: N_('Four-engine jumbo jet'), turboprop: N_('Turboprop'), quadprop: N_('Four-engine propliner'),
  biplane: N_('Biplane'), glider: N_('Glider'), bushplane: N_('Bush plane'), gyroplane: N_('Gyroplane'), balloon: N_('Hot-air balloon'),
};

interface Wing { y: number; span: number; root: number; tip: number; sweep?: number }
interface Spec {
  body: { nose: number; tail: number; w: number; pointed?: boolean };
  wing?: Wing; wing2?: Wing; stab?: Wing;
  /** Engine pods: x offset from the centre line (both sides; 0 = one on the centre line, drawn over the tail), top y, length, width. */
  pods?: { x: number; y: number; len: number; w: number }[];
  /** Propellers: centre and radius (mirrored when x ≠ 50); `a` turns the blades at rest (pushers sit over the body). */
  props?: { x: number; y: number; r: number; blades: number; a?: number }[];
  floats?: boolean; tires?: boolean; canopy: { y: number; len: number; w: number };
  rotor?: { y: number; r: number; blades?: number }; delta?: boolean;
  /** A thin tail boom behind the cabin (helicopter, gyroplane): from y to y + len. */
  boom?: { y: number; len: number; w: number };
  /** Twin fins seen from above: x offset from the centre line, top y, length. */
  fins?: { x: number; y: number; len: number };
  /** A bump over the forward fuselage (the jumbo's upper deck). */
  hump?: { y: number; len: number; w: number };
}

const SPECS: Record<Exclude<AircraftKind, 'balloon'>, Spec> = {
  plane: { body: { nose: 14, tail: 88, w: 12 }, wing: { y: 36, span: 92, root: 15, tip: 11 }, stab: { y: 80, span: 34, root: 9, tip: 6 },
    props: [{ x: 50, y: 12, r: 12, blades: 2 }], canopy: { y: 24, len: 12, w: 8 } },
  twin: { body: { nose: 12, tail: 88, w: 11 }, wing: { y: 38, span: 92, root: 16, tip: 10 }, stab: { y: 81, span: 34, root: 9, tip: 6 },
    pods: [{ x: 19, y: 28, len: 22, w: 7.5 }], props: [{ x: 31, y: 27, r: 10, blades: 3 }], canopy: { y: 18, len: 13, w: 8 } },
  floatplane: { body: { nose: 14, tail: 86, w: 12 }, wing: { y: 34, span: 94, root: 15, tip: 11 }, stab: { y: 79, span: 34, root: 9, tip: 6 },
    props: [{ x: 50, y: 12, r: 12, blades: 2 }], floats: true, canopy: { y: 24, len: 12, w: 8 } },
  helicopter: { body: { nose: 26, tail: 64, w: 22 }, stab: { y: 84, span: 18, root: 5, tip: 4 }, canopy: { y: 27, len: 14, w: 17 }, rotor: { y: 44, r: 44 },
    props: [{ x: 55.5, y: 90, r: 6, blades: 2 }], boom: { y: 58, len: 34, w: 4 } },
  // A high, straight wing on a slim pod with a pusher propeller behind the cabin.
  ultralight: { body: { nose: 22, tail: 52, w: 10 }, wing: { y: 36, span: 98, root: 15, tip: 14 }, stab: { y: 86, span: 30, root: 9, tip: 7 },
    props: [{ x: 50, y: 56, r: 12, blades: 2, a: 90 }], canopy: { y: 24, len: 10, w: 7 }, boom: { y: 50, len: 40, w: 2.6 } },
  motorglider: { body: { nose: 14, tail: 90, w: 8 }, wing: { y: 40, span: 99, root: 10, tip: 4 }, stab: { y: 86, span: 24, root: 6, tip: 4 },
    props: [{ x: 50, y: 13, r: 9, blades: 2 }], canopy: { y: 22, len: 14, w: 6 } },
  jet: { body: { nose: 4, tail: 92, w: 10, pointed: true }, wing: { y: 58, span: 66, root: 38, tip: 6, sweep: 24 }, stab: { y: 86, span: 32, root: 10, tip: 4, sweep: 6 },
    canopy: { y: 18, len: 16, w: 6 }, delta: true },
  fighter: { body: { nose: 4, tail: 93, w: 12, pointed: true }, wing: { y: 58, span: 70, root: 26, tip: 6, sweep: 15 }, stab: { y: 88, span: 40, root: 11, tip: 5, sweep: 7 },
    canopy: { y: 16, len: 15, w: 6 }, fins: { x: 7, y: 72, len: 16 } },
  bizjet: { body: { nose: 10, tail: 88, w: 10 }, wing: { y: 50, span: 76, root: 18, tip: 7, sweep: 14 }, stab: { y: 86, span: 28, root: 8, tip: 4, sweep: 6 },
    pods: [{ x: 9, y: 62, len: 13, w: 6 }], canopy: { y: 14, len: 9, w: 7 } },
  // A wide-body freighter: fat, windowless fuselage and two big engines.
  cargo: { body: { nose: 6, tail: 92, w: 18 }, wing: { y: 44, span: 96, root: 22, tip: 8, sweep: 12 }, stab: { y: 86, span: 40, root: 11, tip: 5, sweep: 6 },
    pods: [{ x: 23, y: 41, len: 16, w: 9 }], canopy: { y: 9, len: 6, w: 11 } },
  airliner: { body: { nose: 5, tail: 93, w: 12 }, wing: { y: 46, span: 96, root: 22, tip: 7, sweep: 18 }, stab: { y: 86, span: 36, root: 10, tip: 5, sweep: 7 },
    pods: [{ x: 21, y: 44, len: 14, w: 7 }], canopy: { y: 9, len: 6, w: 8 } },
  // Two wing engines and a third in the tail.
  trijet: { body: { nose: 5, tail: 93, w: 13 }, wing: { y: 46, span: 96, root: 22, tip: 7, sweep: 18 }, stab: { y: 87, span: 34, root: 9, tip: 5, sweep: 7 },
    pods: [{ x: 22, y: 44, len: 14, w: 7 }, { x: 0, y: 74, len: 14, w: 8 }], canopy: { y: 9, len: 6, w: 8 } },
  quadjet: { body: { nose: 3, tail: 95, w: 15 }, wing: { y: 48, span: 100, root: 25, tip: 7, sweep: 20 }, stab: { y: 87, span: 40, root: 11, tip: 5, sweep: 8 },
    pods: [{ x: 17, y: 43, len: 13, w: 6.5 }, { x: 32, y: 52, len: 12, w: 6 }], canopy: { y: 7, len: 6, w: 9 }, hump: { y: 7, len: 28, w: 10 } },
  turboprop: { body: { nose: 9, tail: 90, w: 11 }, wing: { y: 36, span: 96, root: 14, tip: 9 }, stab: { y: 84, span: 30, root: 8, tip: 5 },
    pods: [{ x: 18, y: 25, len: 20, w: 6.5 }], props: [{ x: 32, y: 24, r: 11, blades: 4 }], canopy: { y: 14, len: 9, w: 8 } },
  quadprop: { body: { nose: 7, tail: 92, w: 12 }, wing: { y: 37, span: 100, root: 15, tip: 8 }, stab: { y: 85, span: 34, root: 9, tip: 5 },
    pods: [{ x: 15, y: 27, len: 18, w: 6 }, { x: 31, y: 29, len: 16, w: 5.5 }],
    props: [{ x: 35, y: 26, r: 7.5, blades: 4 }, { x: 19, y: 28, r: 7.5, blades: 4 }], canopy: { y: 12, len: 8, w: 8 } },
  biplane: { body: { nose: 16, tail: 86, w: 11 }, wing: { y: 32, span: 88, root: 13, tip: 13 }, wing2: { y: 44, span: 82, root: 11, tip: 11 }, stab: { y: 79, span: 32, root: 9, tip: 7 },
    props: [{ x: 50, y: 14, r: 12, blades: 2 }], canopy: { y: 52, len: 9, w: 7 } },
  glider: { body: { nose: 16, tail: 90, w: 7 }, wing: { y: 38, span: 99, root: 9, tip: 4 }, stab: { y: 86, span: 24, root: 6, tip: 4 }, canopy: { y: 20, len: 13, w: 5.5 } },
  bushplane: { body: { nose: 14, tail: 86, w: 13 }, wing: { y: 34, span: 92, root: 16, tip: 13 }, stab: { y: 79, span: 36, root: 10, tip: 7 },
    props: [{ x: 50, y: 12, r: 12.5, blades: 2 }], tires: true, canopy: { y: 24, len: 11, w: 9 } },
  // A rotor that turns freely in the airflow, pushed by a propeller behind the seat.
  gyroplane: { body: { nose: 28, tail: 66, w: 16 }, stab: { y: 88, span: 24, root: 7, tip: 6 }, canopy: { y: 30, len: 12, w: 11 },
    props: [{ x: 50, y: 70, r: 11, blades: 3, a: 60 }], boom: { y: 60, len: 30, w: 3.5 }, rotor: { y: 46, r: 44, blades: 2 } },
};

function mix(hex: string, to: string, t: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [a, b] = [p(hex), p(to)];
  return `#${a.map((v, i) => Math.round(v + (b[i]! - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

const wingPts = (w: Wing, half: number) => {
  const s = w.sweep ?? 0;
  const le = w.y - w.root / 2;
  return [
    `${50 - half},${le}`, `${50 - w.span / 2},${le + s}`, `${50 - w.span / 2},${le + s + w.tip}`, `${50 - half},${le + w.root}`,
    `${50 + half},${le + w.root}`, `${50 + w.span / 2},${le + s + w.tip}`, `${50 + w.span / 2},${le + s}`, `${50 + half},${le}`,
  ].join(' ');
};
const deltaPts = (w: Wing) => {
  const le = w.y - w.root / 2;
  return `50,${le - 6} ${50 - w.span / 2},${le + w.sweep! + w.root * 0.55} ${50 - w.span / 2},${le + w.sweep! + w.root * 0.55 + w.tip} 50,${le + w.root} ${50 + w.span / 2},${le + w.sweep! + w.root * 0.55 + w.tip} ${50 + w.span / 2},${le + w.sweep! + w.root * 0.55}`;
};
function bodyPath(b: Spec['body']) {
  const h = b.w / 2, len = b.tail - b.nose;
  const n = b.pointed ? b.nose : b.nose + h * 0.2;
  return `M50 ${b.nose} C${50 + h * (b.pointed ? 0.5 : 1)} ${n + (b.pointed ? len * 0.12 : 0)} ${50 + h} ${b.nose + len * 0.18} ${50 + h} ${b.nose + len * 0.32}
    L${50 + h * 0.85} ${b.nose + len * 0.66} L${50 + h * 0.3} ${b.tail} L${50 - h * 0.3} ${b.tail} L${50 - h * 0.85} ${b.nose + len * 0.66} L${50 - h} ${b.nose + len * 0.32}
    C${50 - h} ${b.nose + len * 0.18} ${50 - h * (b.pointed ? 0.5 : 1)} ${n + (b.pointed ? len * 0.12 : 0)} 50 ${b.nose} Z`;
}
/** Pods are given as offsets from the centre line. */
const podList = (s: Spec) => (s.pods ?? []).filter((p) => p.x !== 0).flatMap((p) => [{ ...p, x: 50 - p.x }, { ...p, x: 50 + p.x }]);
const centrePods = (s: Spec) => (s.pods ?? []).filter((p) => p.x === 0).map((p) => ({ ...p, x: 50 }));
/** Propeller centres in the 100 box (mirrored pairs for twins). */
export function propCentres(kind: AircraftKind): { x: number; y: number; r: number; blades: number; a?: number }[] {
  if (kind === 'balloon') return [];
  const s = SPECS[kind];
  return (s.props ?? []).flatMap((p) => (p.x === 50 || kind === 'helicopter' ? [p] : [{ ...p, x: 100 - p.x }, p]));
}
export const rotorOf = (kind: AircraftKind) => (kind === 'balloon' ? undefined : SPECS[kind].rotor);

/**
 * The aircraft as SVG elements in a 100 box. `flat` draws one ink (badge
 * symbol, shadow); otherwise lit with gradients in the pilot's colour.
 * `hubsOnly`: leave the spinning parts out (the avatar draws them on top).
 */
export function AircraftArt({ kind, color, flat, ink, hubsOnly }: { kind: AircraftKind; color: string; flat?: boolean; ink?: string; hubsOnly?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const f = flat ? (ink ?? '#FFFFFF') : null;
  // A thin dark edge keeps the shape readable on light and dark maps alike.
  const edge = flat ? undefined : { stroke: 'rgba(10,14,24,0.55)', strokeWidth: 0.9, strokeLinejoin: 'round' as const };
  const body = f ?? `url(#${id}b)`, wing = f ?? `url(#${id}w)`, dark = f ?? mix(color, '#000000', 0.45), glass = f ?? `url(#${id}g)`;
  const defs = flat ? null : (
    <Defs>
      <LinearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor={mix(color, '#000000', 0.35)} /><Stop offset="0.42" stopColor={mix(color, '#FFFFFF', 0.25)} />
        <Stop offset="0.55" stopColor={mix(color, '#FFFFFF', 0.45)} /><Stop offset="1" stopColor={mix(color, '#000000', 0.4)} />
      </LinearGradient>
      <LinearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={mix(color, '#FFFFFF', 0.5)} /><Stop offset="0.45" stopColor={mix(color, '#FFFFFF', 0.22)} /><Stop offset="1" stopColor={mix(color, '#000000', 0.18)} />
      </LinearGradient>
      <LinearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor="#9FD3FF" /><Stop offset="0.45" stopColor="#1B3A66" /><Stop offset="1" stopColor="#0A1528" />
      </LinearGradient>
      <RadialGradient id={`${id}e`} cx="0.35" cy="0.3" r="0.8">
        <Stop offset="0" stopColor={mix(color, '#FFFFFF', 0.55)} /><Stop offset="0.6" stopColor={color} /><Stop offset="1" stopColor={mix(color, '#000000', 0.45)} />
      </RadialGradient>
    </Defs>
  );

  if (kind === 'balloon') {
    return (
      <G>
        {defs}
        <Circle cx={50} cy={50} r={40} fill={f ?? `url(#${id}e)`} stroke={flat ? undefined : 'rgba(10,14,24,0.5)'} strokeWidth={flat ? 0 : 1} />
        {!flat ? Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4;
          return <Line key={i} x1={50} y1={50} x2={50 + 40 * Math.cos(a)} y2={50 + 40 * Math.sin(a)} stroke={i % 2 ? '#FFFFFF' : mix(color, '#000000', 0.3)} strokeOpacity={0.45} strokeWidth={2.2} />;
        }) : null}
        <Circle cx={50} cy={50} r={9} fill={flat ? 'none' : mix(color, '#FFFFFF', 0.6)} stroke={f ?? '#FFFFFF'} strokeWidth={flat ? 3 : 1.5} />
        {!flat ? <Ellipse cx={38} cy={34} rx={13} ry={8} fill="#FFFFFF" opacity={0.35} /> : null}
        <Rect x={46} y={46} width={8} height={8} rx={1.5} fill={flat ? (f ?? '#000') : '#8B5A2B'} />
      </G>
    );
  }

  const s = SPECS[kind];
  const half = s.body.w / 2;
  const spinning = !hubsOnly;
  const pod = (p: { x: number; y: number; len: number; w: number }, key: number | string) => (
    <G key={key}>
      <Rect x={p.x - p.w / 2} y={p.y} width={p.w} height={p.len} rx={p.w / 2} fill={flat ? f! : dark} />
      {!flat ? <Rect x={p.x - p.w / 2 + p.w * 0.22} y={p.y + 1} width={p.w * 0.22} height={p.len - 2} rx={p.w * 0.11} fill="#FFFFFF" opacity={0.35} /> : null}
    </G>
  );
  return (
    <G>
      {defs}
      {s.floats ? [36, 64].map((x) => <Path key={x} d={`M${x} 18 C${x + 4} 22 ${x + 3.4} 30 ${x + 3.2} 44 L${x + 2.2} 74 L${x - 2.2} 74 L${x - 3.2} 44 C${x - 3.4} 30 ${x - 4} 22 ${x} 18 Z`} fill={f ?? '#E9EDF2'} stroke={flat ? 'none' : '#9AA5B1'} strokeWidth={0.8} />) : null}
      {s.floats && !flat ? [36, 64].map((x) => <Line key={`s${x}`} x1={x} y1={30} x2={50 + (x < 50 ? -half : half)} y2={34} stroke="#5C6675" strokeWidth={1.2} />) : null}
      {s.wing2 ? <G opacity={flat ? 1 : 0.9}><Path d={`M${wingPts(s.wing2, half).split(' ').map((p, i) => (i ? 'L' : '') + p.replace(',', ' ')).join(' ')} Z`} fill={wing} {...edge} /></G> : null}
      {s.stab ? <Path d={`M${wingPts(s.stab, half * 0.4).split(' ').map((p, i) => (i ? 'L' : '') + p.replace(',', ' ')).join(' ')} Z`} fill={wing} {...edge} /> : null}
      {s.wing ? (s.delta
        ? <Path d={`M${deltaPts(s.wing).split(' ').map((p, i) => (i ? 'L' : '') + p.replace(',', ' ')).join(' ')} Z`} fill={wing} {...edge} />
        : <Path d={`M${wingPts(s.wing, half).split(' ').map((p, i) => (i ? 'L' : '') + p.replace(',', ' ')).join(' ')} Z`} fill={wing} {...edge} />) : null}
      {/* Wing-tip colour, a little lift for the eye. */}
      {s.wing && !flat && !s.delta ? [-1, 1].map((d) => (
        <Rect key={d} x={d < 0 ? 50 - s.wing!.span / 2 : 50 + s.wing!.span / 2 - 3} y={s.wing!.y - s.wing!.root / 2 + (s.wing!.sweep ?? 0)} width={3} height={s.wing!.tip} fill={color} />
      )) : null}
      {podList(s).map((p, i) => pod(p, i))}
      {/* Big tundra tyres ahead of the wing, so the bush plane reads at a glance. */}
      {s.tires ? [40.5, 59.5].map((x) => <Ellipse key={x} cx={x} cy={23} rx={4.6} ry={6.2} fill={f ?? '#20242C'} stroke={flat ? undefined : '#5C6675'} strokeWidth={flat ? 0 : 1} />) : null}
      {s.boom ? <Rect x={50 - s.boom.w / 2} y={s.boom.y} width={s.boom.w} height={s.boom.len} rx={s.boom.w / 2} fill={body} /> : null}
      <Path d={bodyPath(s.body)} fill={body} {...edge} />
      {s.hump ? <Ellipse cx={50} cy={s.hump.y + s.hump.len / 2} rx={s.hump.w / 2} ry={s.hump.len / 2} fill={flat ? (ink === '#FFFFFF' ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.25)') : mix(color, '#FFFFFF', 0.4)} stroke={flat ? undefined : 'rgba(10,14,24,0.35)'} strokeWidth={0.7} /> : null}
      {centrePods(s).map((p, i) => pod(p, `c${i}`))}
      {s.fins ? [-1, 1].map((d) => <Rect key={`f${d}`} x={50 + d * s.fins!.x - 1.3} y={s.fins!.y} width={2.6} height={s.fins!.len} rx={1.3} fill={dark} />) : null}
      {!flat ? <Path d={`M${50 - half * 0.18} ${s.body.nose + 6} L${50 - half * 0.18} ${s.body.tail - 10}`} stroke="#FFFFFF" strokeOpacity={0.45} strokeWidth={half * 0.22} strokeLinecap="round" /> : null}
      {s.canopy ? <Ellipse cx={50} cy={s.canopy.y + s.canopy.len / 2} rx={s.canopy.w / 2} ry={s.canopy.len / 2} fill={flat ? (ink === '#FFFFFF' ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.35)') : glass} /> : null}
      {s.canopy && !flat ? <Ellipse cx={50 - s.canopy.w * 0.15} cy={s.canopy.y + s.canopy.len * 0.32} rx={s.canopy.w * 0.14} ry={s.canopy.len * 0.18} fill="#FFFFFF" opacity={0.75} /> : null}
      {/* Propellers: blades (flat or still) or just the spinner when the avatar spins them on top. */}
      {propCentres(kind).map((p, i) => (
        <G key={`p${i}`}>
          {spinning ? <Blades x={p.x} y={p.y} r={p.r} n={p.blades} angle={p.a} fill={flat ? f! : '#2A2F38'} /> : null}
          <Circle cx={p.x} cy={p.y} r={2.4} fill={flat ? f! : mix(color, '#FFFFFF', 0.2)} stroke={flat ? 'none' : '#1A1E25'} strokeWidth={0.6} />
        </G>
      ))}
      {s.rotor && spinning ? <Blades x={50} y={s.rotor.y} r={s.rotor.r} n={s.rotor.blades ?? 4} angle={s.rotor.blades === 2 ? 70 : 0} fill={flat ? f! : '#2A2F38'} thin /> : null}
      {s.rotor ? <Circle cx={50} cy={s.rotor.y} r={3.4} fill={flat ? f! : '#2A2F38'} /> : null}
    </G>
  );
}

function Blades({ x, y, r, n, fill, thin, angle = 0 }: { x: number; y: number; r: number; n: number; fill: string; thin?: boolean; angle?: number }) {
  return (
    <G>
      {Array.from({ length: n }, (_, i) => {
        const a = angle + (i * 360) / n;
        const w = thin ? 2.6 : Math.max(2, r * 0.22);
        return <Rect key={i} x={x - w / 2} y={y - r} width={w} height={r} rx={w / 2} fill={fill} transform={`rotate(${a} ${x} ${y})`} />;
      })}
    </G>
  );
}

/** A looping rotation for spinning parts (stopped under Reduce motion). */
function useSpin(ms: number, still: boolean) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) { v.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [ms, still, v]);
  return v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
}
/** A slow float up and down: the shadow drifts and shrinks as the aircraft rises. */
function useFloat(still: boolean) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) { v.setValue(0.5); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(v, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: Platform.OS !== 'web' }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [still, v]);
  return v;
}

/**
 * The animated map avatar. `heading` in degrees (0 = north, clockwise).
 * `animate` false gives a still picture (lists, previews under Reduce motion).
 */
export function AircraftAvatar({ kind, color, size = 56, heading = 0, animate = true, testID }: { kind: AircraftKind; color: string; size?: number; heading?: number; animate?: boolean; testID?: string }) {
  const still = useStill() || !animate;
  const prop = useSpin(180, still);
  const rotor = useSpin(520, still);
  const lift = useFloat(still);
  const k = size / 100;
  const props = propCentres(kind);
  const r = rotorOf(kind);
  const shadowShift = lift.interpolate({ inputRange: [0, 1], outputRange: [size * 0.07, size * 0.12] });
  const shadowScale = lift.interpolate({ inputRange: [0, 1], outputRange: [0.94, 0.86] });
  const bodyScale = lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] });
  const sway = kind === 'balloon' ? lift.interpolate({ inputRange: [0, 1], outputRange: ['-3deg', '3deg'] }) : '0deg';
  return (
    <View testID={testID} accessibilityLabel={t(AIRCRAFT_NAMES[kind])} style={{ width: size, height: size, transform: [{ rotate: `${heading}deg` }] }} pointerEvents="none">
      {/* Shadow on the ground, below and behind. */}
      <Animated.View style={{ position: 'absolute', width: size, height: size, opacity: 0.22, transform: [{ translateX: shadowShift }, { translateY: shadowShift }, { scale: shadowScale }] }}>
        <Svg width={size} height={size} viewBox="0 0 100 100"><AircraftArt kind={kind} color="#000000" flat ink="#000000" /></Svg>
      </Animated.View>
      <Animated.View style={{ position: 'absolute', width: size, height: size, transform: [{ scale: bodyScale }, { rotate: sway }] }}>
        <Svg width={size} height={size} viewBox="0 0 100 100"><AircraftArt kind={kind} color={color} hubsOnly /></Svg>
        {props.map((p, i) => (
          <Animated.View key={i} style={{ position: 'absolute', left: (p.x - p.r) * k, top: (p.y - p.r) * k, width: 2 * p.r * k, height: 2 * p.r * k, transform: [{ rotate: prop }] }}>
            <Svg width={2 * p.r * k} height={2 * p.r * k} viewBox={`0 0 ${2 * p.r} ${2 * p.r}`}>
              {/* A faint disc, as a fast propeller looks, under the blades. */}
              {!still ? <Circle cx={p.r} cy={p.r} r={p.r} fill="#FFFFFF" opacity={0.18} /> : null}
              <Blades x={p.r} y={p.r} r={p.r} n={p.blades} angle={p.a} fill="#2A2F38" />
            </Svg>
          </Animated.View>
        ))}
        {r ? (
          <Animated.View style={{ position: 'absolute', left: (50 - r.r) * k, top: (r.y - r.r) * k, width: 2 * r.r * k, height: 2 * r.r * k, transform: [{ rotate: rotor }] }}>
            <Svg width={2 * r.r * k} height={2 * r.r * k} viewBox={`0 0 ${2 * r.r} ${2 * r.r}`}>
              {!still ? <Circle cx={r.r} cy={r.r} r={r.r} fill="#FFFFFF" opacity={0.12} /> : null}
              <Blades x={r.r} y={r.r} r={r.r} n={r.blades ?? 4} angle={r.blades === 2 ? 70 : 0} fill="#2A2F38" thin />
            </Svg>
          </Animated.View>
        ) : null}
      </Animated.View>
    </View>
  );
}
