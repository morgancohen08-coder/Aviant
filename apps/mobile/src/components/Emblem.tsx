/**
 * A pilot's emblem, drawn as SVG so it looks the same on the map, the boards
 * and the share cards (which are exported as images). Shapes and symbols are
 * original simple geometry. Shop extras add aircraft drawn with 3D shading
 * and finishes (glossy, chrome, gold, glass) that light the badge like a
 * physical pin: a gradient body, a specular highlight and a soft shadow.
 */
import { AircraftArt, type AircraftKind } from './Aircraft';
import { initials as toInitials, SHOP_GLYPHS, type Emblem as EmblemT, type EmblemFinish, type EmblemGlyph, type EmblemShape } from '@airspace/core';
import { useId } from 'react';
import { Circle, ClipPath, Defs, Ellipse, G, Line, LinearGradient, Path, Polygon, Rect, Stop, Svg, Text as SvgText } from 'react-native-svg';
import { N_, t } from '../lib/i18n';

const SHAPES: Record<EmblemShape, (fill: string, stroke: string) => React.ReactElement> = {
  hex: (f, s) => <Polygon points="50,3 91,26.5 91,73.5 50,97 9,73.5 9,26.5" fill={f} stroke={s} strokeWidth={5} strokeLinejoin="round" />,
  circle: (f, s) => <Circle cx={50} cy={50} r={46} fill={f} stroke={s} strokeWidth={5} />,
  shield: (f, s) => <Path d="M50 4 L91 17 V48 C91 74 72 89 50 97 C28 89 9 74 9 48 V17 Z" fill={f} stroke={s} strokeWidth={5} strokeLinejoin="round" />,
  diamond: (f, s) => <Polygon points="50,3 97,50 50,97 3,50" fill={f} stroke={s} strokeWidth={5} strokeLinejoin="round" />,
  roundel: (f, s) => (
    <G>
      <Circle cx={50} cy={50} r={46} fill={f} stroke={s} strokeWidth={5} />
      <Circle cx={50} cy={50} r={36} fill="none" stroke={s} strokeWidth={3} opacity={0.85} />
    </G>
  ),
  octagon: (f, s) => <Polygon points="31,4 69,4 96,31 96,69 69,96 31,96 4,69 4,31" fill={f} stroke={s} strokeWidth={5} strokeLinejoin="round" />,
  wings: (f, s) => (
    <G>
      {[1, -1].map((d) => (
        <Path key={d} d={`M${50 + d * 24} 40 C${50 + d * 36} 30 ${50 + d * 44} 28 ${50 + d * 48} 24 C${50 + d * 47} 36 ${50 + d * 42} 44 ${50 + d * 36} 48 C${50 + d * 42} 50 ${50 + d * 44} 54 ${50 + d * 44} 58 C${50 + d * 38} 60 ${50 + d * 32} 62 ${50 + d * 24} 62 Z`}
          fill={f} stroke={s} strokeWidth={3.5} strokeLinejoin="round" />
      ))}
      <Circle cx={50} cy={50} r={30} fill={f} stroke={s} strokeWidth={5} />
    </G>
  ),
};

/** Where the symbol sits: most shapes use the middle half; the wings badge has a smaller centre. */
const GLYPH_BOX: Partial<Record<EmblemShape, string>> = { wings: 'translate(32 32) scale(1.5)', roundel: 'translate(29 29) scale(1.75)' };

/** The finish's lighting: body gradient stops (top to bottom), ring colours, highlight strength. */
function finishLook(finish: EmblemFinish, color: string, ring: string) {
  const light = shadeHex(color, 0.35), dark = shadeHex(color, -0.35);
  switch (finish) {
    case 'glossy': return { body: [light, color, dark], ring: [ring, ring], shine: 0.38, glass: false };
    case 'chrome': return { body: [shadeHex(color, 0.5), color, shadeHex(color, -0.5)], ring: ['#FFFFFF', '#8E9AAF', '#E9EDF2', '#5F6B7A'], shine: 0.5, glass: false };
    case 'gold': return { body: [light, color, dark], ring: ['#FFF3B0', '#E0B000', '#FFE27A', '#8A6B00'], shine: 0.42, glass: false };
    case 'glass': return { body: [shadeHex(color, 0.45), color, color], ring: ['rgba(255,255,255,0.95)', 'rgba(255,255,255,0.55)'], shine: 0.55, glass: true };
    default: return null;
  }
}

/** Lighten (amt > 0) or darken a #RRGGBB colour. */
function shadeHex(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}


/** Symbols in a 24×24 box: the pilot's aircraft seen from above (or initials). */
function Glyph({ glyph, ink, name }: { glyph: EmblemGlyph; ink: string; name: string }) {
  if (glyph === 'initials') {
    return <SvgText fontFamily="Helvetica Neue, Helvetica, Arial, sans-serif" x={12} y={16.6} fontSize={toInitials(name).length > 1 ? 11.5 : 14} fontWeight="800" fill={ink} textAnchor="middle">{toInitials(name)}</SvgText>;
  }
  return <G transform="translate(-0.6 -0.6) scale(0.25)"><AircraftArt kind={glyph as AircraftKind} color="#000000" flat ink={ink} /></G>;
}

/** Dark ink on light emblem colours, white on the rest. */
export const inkFor = (color: string) => (['#FFB400', '#F76707', '#C9A227', '#9AA5B1', '#00B4D8'].includes(color) ? '#14181F' : '#FFFFFF');

const isShopGlyph = (g: EmblemGlyph) => (SHOP_GLYPHS as readonly string[]).includes(g);

/** Just the SVG elements (for embedding in a larger SVG, like a share card). */
export function EmblemShapes({ emblem, name, x = 0, y = 0, size = 100, ring = '#FFFFFF' }: { emblem: EmblemT; name: string; x?: number; y?: number; size?: number; ring?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const k = size / 100;
  const ink = inkFor(emblem.color);
  const look = finishLook(emblem.finish ?? 'flat', emblem.color, ring);
  const box = GLYPH_BOX[emblem.shape] ?? 'translate(24 24) scale(2.17)';
  // Shop aircraft and any 3D finish get a raised symbol: a soft shadow under a lit face.
  const raised = !!look || isShopGlyph(emblem.glyph);
  const glyphInk = raised ? `url(#${uid}-ink)` : ink;
  if (!look && !raised) {
    return (
      <G transform={`translate(${x} ${y}) scale(${k})`}>
        {SHAPES[emblem.shape](emblem.color, ring)}
        <G transform={box}><Glyph glyph={emblem.glyph} ink={ink} name={name} /></G>
      </G>
    );
  }
  return (
    <G transform={`translate(${x} ${y}) scale(${k})`}>
      <Defs>
        <LinearGradient id={`${uid}-body`} x1="0" y1="0" x2="0" y2="1">
          {(look?.body ?? [emblem.color, emblem.color]).map((c, i, a) => <Stop key={i} offset={i / (a.length - 1)} stopColor={c} stopOpacity={look?.glass ? 0.82 : 1} />)}
        </LinearGradient>
        <LinearGradient id={`${uid}-ring`} x1="0" y1="0" x2="1" y2="1">
          {(look?.ring ?? [ring, ring]).map((c, i, a) => <Stop key={i} offset={i / (a.length - 1)} stopColor={c} />)}
        </LinearGradient>
        <LinearGradient id={`${uid}-ink`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={ink === '#FFFFFF' ? '#FFFFFF' : '#3A4150'} />
          <Stop offset="1" stopColor={ink === '#FFFFFF' ? '#D5DCE6' : '#0B0E14'} />
        </LinearGradient>
        <ClipPath id={`${uid}-clip`}>{SHAPES[emblem.shape]('#000', 'none')}</ClipPath>
      </Defs>
      {SHAPES[emblem.shape](look ? `url(#${uid}-body)` : emblem.color, look ? `url(#${uid}-ring)` : ring)}
      {look ? (
        <G clipPath={`url(#${uid}-clip)`}>
          <Ellipse cx={50} cy={24} rx={40} ry={20} fill="#FFFFFF" opacity={look.shine} />
          <Ellipse cx={50} cy={96} rx={46} ry={18} fill="#000000" opacity={look.glass ? 0.08 : 0.16} />
        </G>
      ) : null}
      <G transform={`translate(0 1.6) ${box}`} opacity={0.3}><Glyph glyph={emblem.glyph} ink="#000000" name={name} /></G>
      <G transform={box}><Glyph glyph={emblem.glyph} ink={glyphInk} name={name} /></G>
    </G>
  );
}

export default function Emblem({ emblem, name, size = 40, ring, testID }: { emblem: EmblemT; name: string; size?: number; ring?: string; testID?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" testID={testID} accessibilityLabel={`${name}'s emblem`}>
      <EmblemShapes emblem={emblem} name={name} ring={ring} />
    </Svg>
  );
}
