/**
 * A pilot's emblem, drawn as SVG so it looks the same on the map, the boards
 * and the share cards (which are exported as images). Shapes and symbols are
 * original simple geometry. Shop extras add aircraft drawn with 3D shading
 * and finishes (glossy, chrome, gold, glass) that light the badge like a
 * physical pin: a gradient body, a specular highlight and a soft shadow.
 */
import { initials as toInitials, SHOP_GLYPHS, type Emblem as EmblemT, type EmblemFinish, type EmblemGlyph, type EmblemShape } from '@airspace/core';
import { useId } from 'react';
import { Circle, ClipPath, Defs, Ellipse, G, Line, LinearGradient, Path, Polygon, Rect, Stop, Svg, Text as SvgText } from 'react-native-svg';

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

function star(cx: number, cy: number, r: number) {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

/** Symbols in a 24×24 box. */
function Glyph({ glyph, ink, name }: { glyph: EmblemGlyph; ink: string; name: string }) {
  switch (glyph) {
    case 'plane': return <Path d="M12 1.5 L13.4 8.6 L21.5 12.4 V14.2 L13.4 12.4 L13 18.2 L15.6 20.2 V21.6 L12 20.6 L8.4 21.6 V20.2 L11 18.2 L10.6 12.4 L2.5 14.2 V12.4 L10.6 8.6 Z" fill={ink} />;
    case 'star': return <Polygon points={star(12, 12.6, 10.5)} fill={ink} />;
    case 'mountain': return <Path d="M1.5 19.5 L8.8 6.5 L13 13.2 L15.6 9.6 L22.5 19.5 Z" fill={ink} />;
    case 'bolt': return <Path d="M13.5 1.5 L4.5 13.5 H11 L9.8 22.5 L19.5 9.8 H13 Z" fill={ink} />;
    case 'compass': return (
      <G>
        <Circle cx={12} cy={12} r={9.5} fill="none" stroke={ink} strokeWidth={2.2} />
        <Path d="M12 3.5 L14.6 12 L12 20.5 L9.4 12 Z" fill={ink} />
      </G>
    );
    case 'wave': return (
      <G fill="none" stroke={ink} strokeWidth={2.6} strokeLinecap="round">
        <Path d="M2 9.5 C5 6 8 6 11 9.5 S17 13 22 9" />
        <Path d="M2 16 C5 12.5 8 12.5 11 16 S17 19.5 22 15.5" />
      </G>
    );
    case 'sun': return (
      <G stroke={ink} strokeWidth={2.2} strokeLinecap="round">
        <Circle cx={12} cy={12} r={4.6} fill={ink} />
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4;
          return <Line key={i} x1={12 + 7.4 * Math.cos(a)} y1={12 + 7.4 * Math.sin(a)} x2={12 + 10.5 * Math.cos(a)} y2={12 + 10.5 * Math.sin(a)} />;
        })}
      </G>
    );
    case 'feather': return <Path d="M20.5 2 C12 3 5.5 9.5 4.5 19 L3 21.5 L4.6 22 L6.4 19.6 C14.5 18.5 20 12 20.5 2 Z M7 18 L15 9" fill={ink} stroke={ink} strokeWidth={0.6} />;
    // Shop aircraft (original drawings).
    case 'jet': return <Path d="M12 1 L13.2 6 L13.4 10 L21.5 17 V18.6 L13.6 16 L13.4 19 L16 21.2 V22.6 L12 21.6 L8 22.6 V21.2 L10.6 19 L10.4 16 L2.5 18.6 V17 L10.6 10 L10.8 6 Z" fill={ink} />;
    case 'airliner': return (
      <G fill={ink}>
        <Path d="M12 1.2 C12.9 1.2 13.3 2.4 13.3 4 V9.2 L22.5 14 V15.6 L13.3 13 V18.6 L16.2 20.8 V22 L12 21 L7.8 22 V20.8 L10.7 18.6 V13 L1.5 15.6 V14 L10.7 9.2 V4 C10.7 2.4 11.1 1.2 12 1.2 Z" />
        <Rect x={6.2} y={11.6} width={1.8} height={3.2} rx={0.9} />
        <Rect x={16} y={11.6} width={1.8} height={3.2} rx={0.9} />
      </G>
    );
    case 'biplane': return (
      <G fill={ink} stroke={ink}>
        <Rect x={1.5} y={5.5} width={21} height={2.6} rx={1.3} strokeWidth={0} />
        <Rect x={2.5} y={12.6} width={19} height={2.4} rx={1.2} strokeWidth={0} />
        <Line x1={5.5} y1={8} x2={5.5} y2={12.8} strokeWidth={1.2} />
        <Line x1={18.5} y1={8} x2={18.5} y2={12.8} strokeWidth={1.2} />
        <Circle cx={12} cy={11} r={3.2} strokeWidth={0} />
        <Line x1={12} y1={4} x2={12} y2={18} strokeWidth={1.4} strokeLinecap="round" />
        <Line x1={9.5} y1={14} x2={8.5} y2={19} strokeWidth={1.2} />
        <Line x1={14.5} y1={14} x2={15.5} y2={19} strokeWidth={1.2} />
        <Circle cx={8.3} cy={20} r={1.6} strokeWidth={0} />
        <Circle cx={15.7} cy={20} r={1.6} strokeWidth={0} />
      </G>
    );
    case 'floatplane': return (
      <G fill={ink} stroke={ink}>
        <Path d="M2 11 C2 9.5 4 8.6 7 8.6 H16.5 L21.5 5.6 V11.6 L17 12.8 H6 C3.5 12.8 2 12.2 2 11 Z" strokeWidth={0} />
        <Rect x={5.5} y={6.4} width={10} height={1.8} rx={0.9} strokeWidth={0} />
        <Line x1={8} y1={12.6} x2={7.4} y2={17} strokeWidth={1.2} />
        <Line x1={14} y1={12.6} x2={14.6} y2={17} strokeWidth={1.2} />
        <Path d="M2.5 17 H19 C20 17 20.6 17.8 20.2 18.6 C19.9 19.2 19.3 19.4 18.6 19.4 H4 C3 19.4 2.5 18.4 2.5 17 Z" strokeWidth={0} />
      </G>
    );
    case 'helicopter': return (
      <G fill={ink} stroke={ink}>
        <Line x1={2} y1={4.5} x2={20} y2={4.5} strokeWidth={1.6} strokeLinecap="round" />
        <Line x1={11} y1={4.5} x2={11} y2={7.5} strokeWidth={1.6} />
        <Path d="M4.5 12.5 C4.5 9.3 7 7.4 10.5 7.4 H13 C15.4 7.4 16.5 9.2 16.5 11 V13.6 C16.5 14.6 15.8 15.4 14.8 15.4 H7.4 C5.8 15.4 4.5 14.2 4.5 12.5 Z" strokeWidth={0} />
        <Path d="M16 10.4 H21.6 L22.6 8 V12.6 L21.4 12 H16 Z" strokeWidth={0} />
        <Line x1={7.5} y1={15.4} x2={6.8} y2={18.6} strokeWidth={1.2} />
        <Line x1={14} y1={15.4} x2={14.6} y2={18.6} strokeWidth={1.2} />
        <Line x1={3.5} y1={18.8} x2={17.5} y2={18.8} strokeWidth={1.6} strokeLinecap="round" />
      </G>
    );
    case 'glider': return <Path d="M11.3 2.5 C11.3 1.8 12.7 1.8 12.7 2.5 V9 L23 10.2 V11.6 L12.7 11.4 V18.6 L15.6 19.6 V21 L12 20.6 L8.4 21 V19.6 L11.3 18.6 V11.4 L1 11.6 V10.2 L11.3 9 Z" fill={ink} />;
    case 'bushplane': return (
      <G fill={ink} stroke={ink}>
        <Path d="M2.5 12 C2.5 10.2 4.4 9.4 7 9.4 H16 L21.5 6.4 V12.4 L16.5 13.8 H6.5 C4 13.8 2.5 13.2 2.5 12 Z" strokeWidth={0} />
        <Rect x={5} y={7.2} width={11} height={1.8} rx={0.9} strokeWidth={0} />
        <Line x1={8} y1={13.6} x2={7} y2={17.2} strokeWidth={1.4} />
        <Line x1={10.5} y1={13.6} x2={11.5} y2={17.2} strokeWidth={1.4} />
        <Circle cx={7} cy={18.6} r={2.6} strokeWidth={0} />
        <Circle cx={11.8} cy={18.6} r={2.6} strokeWidth={0} />
        <Circle cx={20.4} cy={13.8} r={1} strokeWidth={0} />
      </G>
    );
    case 'balloon': return (
      <G fill={ink} stroke={ink}>
        <Path d="M12 1.5 C17 1.5 20 5 20 9 C20 12.6 16.4 15.2 14 17 H10 C7.6 15.2 4 12.6 4 9 C4 5 7 1.5 12 1.5 Z" strokeWidth={0} />
        <Line x1={10} y1={17} x2={10.4} y2={19.4} strokeWidth={1} />
        <Line x1={14} y1={17} x2={13.6} y2={19.4} strokeWidth={1} />
        <Rect x={9.6} y={19.4} width={4.8} height={3.2} rx={0.8} strokeWidth={0} />
      </G>
    );
    case 'initials': return <SvgText fontFamily="Helvetica Neue, Helvetica, Arial, sans-serif" x={12} y={16.6} fontSize={toInitials(name).length > 1 ? 11.5 : 14} fontWeight="800" fill={ink} textAnchor="middle">{toInitials(name)}</SvgText>;
  }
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
