/**
 * The profile banner behind a pilot's emblem. With no frame it's a soft wash
 * of the theme colour; a design (frame) adds its own gradient and trim, and a
 * banner colour replaces the gradient. Original simple shapes, drawn as SVG.
 */
import { colourStops, frameLook, type FrameLook } from '@airspace/core';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Circle, Defs, Ellipse, G, Line, LinearGradient, Path, Polygon, Rect, Stop, Svg } from 'react-native-svg';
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
    case 'runway': {
      // A runway seen from above, running under the emblem: edge lines, threshold bars and centreline dashes.
      const y0 = cy - 34, y1 = cy + 34;
      const bars = (x: number) => [0, 1, 2, 3, 4, 5].map((i) => <Rect key={`${x}-${i}`} x={x} y={y0 + 8 + i * 9.6} width={22} height={5} fill={ink} />);
      return <>
        <Line x1={0} y1={y0} x2={W} y2={y0} stroke={ink} strokeWidth={2.5} />
        <Line x1={0} y1={y1} x2={W} y2={y1} stroke={ink} strokeWidth={2.5} />
        {bars(14)}{bars(W - 36)}
        {[52, 92, 252, 292].map((x) => <Rect key={x} x={x} y={cy - 2} width={24} height={4} fill={ink} opacity={0.8} />)}
      </>;
    }
    case 'clouds': {
      const cloud = (x: number, y: number, k: number) => (
        <G key={`${x}-${y}`} opacity={0.85}>
          <Ellipse cx={x} cy={y} rx={26 * k} ry={12 * k} fill={ink} />
          <Circle cx={x - 10 * k} cy={y - 8 * k} r={11 * k} fill={ink} />
          <Circle cx={x + 8 * k} cy={y - 11 * k} r={14 * k} fill={ink} />
        </G>
      );
      return <>{[[46, 40, 1], [70, 128, 0.8], [312, 48, 1.1], [286, 132, 0.7], [16, 92, 0.6], [346, 100, 0.6]].map(([x, y, k]) => cloud(x!, y!, k!))}</>;
    }
    case 'contours': {
      // Topographic lines around two hills, kept clear of the emblem.
      const rings = (x: number, y: number) => [16, 30, 44, 58].map((r, i) => (
        <Path key={`${x}-${r}`} d={`M ${x - r} ${y} C ${x - r} ${y - r * 0.8}, ${x + r * 0.9} ${y - r * 0.9}, ${x + r} ${y} S ${x - r * 0.6} ${y + r * 0.9}, ${x - r} ${y}`} fill="none" stroke={ink} strokeWidth={1.6} opacity={0.9 - i * 0.15} />
      ));
      return <>{rings(52, 64)}{rings(312, 112)}</>;
    }
    case 'compass': {
      // A compass rose behind the emblem: a ring with ticks and four long points.
      const ticks = Array.from({ length: 36 }, (_, k) => {
        const a = (k * Math.PI) / 18, r0 = k % 9 === 0 ? 62 : 70;
        return <Line key={k} x1={cx + r0 * Math.cos(a)} y1={cy + r0 * Math.sin(a)} x2={cx + 76 * Math.cos(a)} y2={cy + 76 * Math.sin(a)} stroke={ink} strokeWidth={k % 9 === 0 ? 3 : 1.5} />;
      });
      const point = (a: number) => {
        const tip = [cx + 120 * Math.cos(a), cy + 120 * Math.sin(a)], l = [cx + 80 * Math.cos(a - 0.12), cy + 80 * Math.sin(a - 0.12)], r = [cx + 80 * Math.cos(a + 0.12), cy + 80 * Math.sin(a + 0.12)];
        return <Polygon key={a} points={`${l.join(',')} ${tip.join(',')} ${r.join(',')}`} fill={ink} />;
      };
      return <><Circle cx={cx} cy={cy} r={76} fill="none" stroke={ink} strokeWidth={2} />{ticks}{[0, Math.PI / 2, Math.PI, -Math.PI / 2].map(point)}</>;
    }
    case 'contrails':
      // Long diagonal trails, two at a time, like a pair of jets passing over.
      return <>{[-120, -40, 200, 280].map((x, i) => (
        <G key={x} opacity={0.85}>
          <Line x1={x} y1={H + 10} x2={x + 170} y2={-10} stroke={ink} strokeWidth={3} strokeLinecap="round" />
          <Line x1={x + 9} y1={H + 10} x2={x + 179} y2={-10} stroke={ink} strokeWidth={3} strokeLinecap="round" opacity={0.6 - i * 0.05} />
        </G>
      ))}</>;
    case 'graticule': {
      // Curved lines of latitude and longitude, as on a globe.
      const lon = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => <Path key={`lon${k}`} d={`M ${cx + k * 44} ${-10} Q ${cx + k * 52} ${cy} ${cx + k * 44} ${H + 10}`} fill="none" stroke={ink} strokeWidth={1.2} opacity={0.7} />);
      const lat = [-2, -1, 0, 1, 2].map((k) => <Path key={`lat${k}`} d={`M -10 ${cy + k * 34} Q ${cx} ${cy + k * 34 - 18} ${W + 10} ${cy + k * 34}`} fill="none" stroke={ink} strokeWidth={1.2} opacity={0.7} />);
      return <>{lon}{lat}</>;
    }
    case 'laurels': {
      // A laurel branch at each side, curving up and in, leaves on both sides of the stem.
      const branch = (dir: 1 | -1) => {
        const x0 = dir === -1 ? 34 : W - 34;
        const pt = (t: number) => ({ x: x0 + dir * -1 * 26 * Math.sin(t * 1.4), y: H - 18 - t * 120 });
        const leaves = Array.from({ length: 7 }, (_, i) => {
          const t = (i + 0.6) / 7.5, p = pt(t);
          return [1, -1].map((side) => {
            const x = p.x + side * 9, y = p.y;
            const rot = side * 50 + dir * 10;
            return <Ellipse key={`${dir}-${i}-${side}`} cx={x} cy={y} rx={10} ry={4.5} fill={ink} transform={`rotate(${rot} ${x} ${y})`} />;
          });
        });
        const d = Array.from({ length: 21 }, (_, k) => { const p = pt(k / 20); return `${k ? 'L' : 'M'} ${p.x} ${p.y}`; }).join(' ');
        return <G key={dir}><Path d={d} fill="none" stroke={ink} strokeWidth={2.2} />{leaves}</G>;
      };
      return <>{branch(-1)}{branch(1)}</>;
    }
    default:
      return null;
  }
}

export default function Banner({ frame, colour, children, testID }: { frame: string | null | undefined; colour?: string | null; children: ReactNode; testID?: string }) {
  const look = frameLook(frame);
  const stops = colourStops(colour);
  const [a, b] = stops ?? look?.colors ?? [colors.accentSoft, colors.raised];
  const plain = !look && !stops;
  return (
    <View testID={testID} style={{ borderRadius: radius.card, overflow: 'hidden', height: H, alignItems: 'center', justifyContent: 'center', borderWidth: plain ? 1 : 0, borderColor: colors.line }}>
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
