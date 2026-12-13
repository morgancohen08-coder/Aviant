/**
 * The profile banner behind a pilot's emblem. With no frame it's a soft wash
 * of the theme colour; a milestone frame adds its own gradient and trim
 * (wings, stamps, stars or hexes). Original simple shapes, drawn as SVG.
 */
import { frameLook, type FrameLook } from '@airspace/core';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Circle, Defs, G, LinearGradient, Path, Polygon, Rect, Stop, Svg } from 'react-native-svg';
import { colors, radius } from '../theme';

const W = 360, H = 170;

function Trim({ look }: { look: FrameLook }) {
  const ink = 'rgba(255,255,255,0.85)';
  const cx = W / 2, cy = H / 2;
  switch (look.trim) {
    case 'wings': {
      // Two swept wings either side of the emblem, three feathers each.
      const wing = (dir: 1 | -1) => (
        <G key={dir}>
          {[0, 1, 2].map((i) => (
            <Path key={i} d={`M ${cx + dir * 66} ${cy - 6 + i * 13} q ${dir * 46} ${-18 + i * 4} ${dir * (92 - i * 18)} ${-26 + i * 10} q ${dir * -30} ${22 - i * 3} ${dir * -(92 - i * 18)} ${34 - i * 8} z`} fill={ink} opacity={0.9 - i * 0.2} />
          ))}
        </G>
      );
      return <>{wing(1)}{wing(-1)}</>;
    }
    case 'stamps':
      return <>{[[40, 34, 22], [96, 128, 16], [300, 40, 18], [262, 130, 24], [330, 112, 12], [24, 120, 12]].map(([x, y, r], i) => (
        <G key={i}><Circle cx={x} cy={y} r={r} fill="none" stroke={ink} strokeWidth={3} /><Circle cx={x} cy={y} r={r! - 6} fill="none" stroke={ink} strokeWidth={1.5} strokeDasharray="3 3" /></G>
      ))}</>;
    case 'stars':
      return <>{[[34, 36, 9], [82, 126, 6], [118, 30, 5], [250, 34, 7], [300, 120, 10], [336, 52, 5], [56, 84, 4], [282, 80, 4]].map(([x, y, r], i) => {
        const pts = Array.from({ length: 10 }, (_, k) => { const a = -Math.PI / 2 + (k * Math.PI) / 5; const rr = k % 2 ? r! * 0.45 : r!; return `${x! + rr * Math.cos(a)},${y! + rr * Math.sin(a)}`; }).join(' ');
        return <Polygon key={i} points={pts} fill={ink} />;
      })}</>;
    case 'hex': {
      const hex = (x: number, y: number, r: number) => Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + (k * Math.PI) / 3; return `${x + r * Math.cos(a)},${y + r * Math.sin(a)}`; }).join(' ');
      const out: ReactNode[] = [];
      for (let col = 0; col < 12; col++) for (let row = 0; row < 5; row++) {
        const x = col * 31 + (row % 2 ? 15.5 : 0), y = row * 27 + 20;
        if (Math.abs(x - cx) < 80 && Math.abs(y - cy) < 70) continue;
        out.push(<Polygon key={`${col}-${row}`} points={hex(x, y, 16)} fill="none" stroke={ink} strokeWidth={1.5} opacity={0.6} />);
      }
      return <>{out}</>;
    }
    default:
      return null;
  }
}

export default function Banner({ frame, children, testID }: { frame: string | null | undefined; children: ReactNode; testID?: string }) {
  const look = frameLook(frame);
  const [a, b] = look?.colors ?? [colors.accentSoft, colors.raised];
  return (
    <View testID={testID} style={{ borderRadius: radius.card, overflow: 'hidden', height: H, alignItems: 'center', justifyContent: 'center', borderWidth: look ? 0 : 1, borderColor: colors.line }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id="banner" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={a} />
            <Stop offset="1" stopColor={b} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={W} height={H} fill="url(#banner)" />
        {look ? <Trim look={look} /> : null}
      </Svg>
      {children}
    </View>
  );
}
