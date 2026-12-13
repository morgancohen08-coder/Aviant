/**
 * A pilot's emblem, drawn as SVG so it looks the same on the map, the boards
 * and the share cards (which are exported as images). Shapes and symbols are
 * original simple geometry.
 */
import { initials as toInitials, type Emblem as EmblemT, type EmblemGlyph, type EmblemShape } from '@airspace/core';
import { Circle, G, Line, Path, Polygon, Svg, Text as SvgText } from 'react-native-svg';

const SHAPES: Record<EmblemShape, (fill: string, stroke: string) => React.ReactElement> = {
  hex: (f, s) => <Polygon points="50,3 91,26.5 91,73.5 50,97 9,73.5 9,26.5" fill={f} stroke={s} strokeWidth={5} strokeLinejoin="round" />,
  circle: (f, s) => <Circle cx={50} cy={50} r={46} fill={f} stroke={s} strokeWidth={5} />,
  shield: (f, s) => <Path d="M50 4 L91 17 V48 C91 74 72 89 50 97 C28 89 9 74 9 48 V17 Z" fill={f} stroke={s} strokeWidth={5} strokeLinejoin="round" />,
  diamond: (f, s) => <Polygon points="50,3 97,50 50,97 3,50" fill={f} stroke={s} strokeWidth={5} strokeLinejoin="round" />,
};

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
    case 'initials': return <SvgText fontFamily="Helvetica Neue, Helvetica, Arial, sans-serif" x={12} y={16.6} fontSize={toInitials(name).length > 1 ? 11.5 : 14} fontWeight="800" fill={ink} textAnchor="middle">{toInitials(name)}</SvgText>;
  }
}

/** Dark ink on light emblem colours, white on the rest. */
export const inkFor = (color: string) => (['#FFB400', '#F76707'].includes(color) ? '#14181F' : '#FFFFFF');

/** Just the SVG elements (for embedding in a larger SVG, like a share card). */
export function EmblemShapes({ emblem, name, x = 0, y = 0, size = 100, ring = '#FFFFFF' }: { emblem: EmblemT; name: string; x?: number; y?: number; size?: number; ring?: string }) {
  const k = size / 100;
  const ink = inkFor(emblem.color);
  return (
    <G transform={`translate(${x} ${y}) scale(${k})`}>
      {SHAPES[emblem.shape](emblem.color, ring)}
      <G transform="translate(24 24) scale(2.17)">
        <Glyph glyph={emblem.glyph} ink={ink} name={name} />
      </G>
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
