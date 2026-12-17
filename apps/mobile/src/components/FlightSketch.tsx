/**
 * A light drawing of a posted flight: its hexes and the route over them, no
 * basemap (so a feed full of posts doesn't start a map engine per post). The
 * post screen shows the real map.
 */
import { cellsToGeoJSON } from '@airspace/core';
import { useMemo } from 'react';
import { Circle, Polygon, Polyline, Svg } from 'react-native-svg';
import { textToH3 } from '../lib/hexes';
import { colors } from '../theme';
import { t } from '../lib/i18n';

type P = [number, number];

export default function FlightSketch({ cells, route, width, height }: { cells: string[]; route: P[][]; width: number; height: number }) {
  const art = useMemo(() => {
    const rings = cells.map((c) => cellsToGeoJSON([textToH3(c)]).features[0]!.geometry.coordinates[0] as P[]);
    const lines = route.filter((l) => l.length > 1);
    const pts = [...rings.flat(), ...lines.flat()];
    if (!pts.length) return null;
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const [lon, lat] of pts) { w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat); }
    const kx = Math.cos(((s + n) / 2) * Math.PI / 180);
    const pad = 16;
    const gw = Math.max((e - w) * kx, 1e-6), gh = Math.max(n - s, 1e-6);
    const k = Math.min((width - 2 * pad) / gw, (height - 2 * pad) / gh);
    const ox = (width - gw * k) / 2, oy = (height - gh * k) / 2;
    const proj = ([lon, lat]: P): P => [ox + (lon - w) * kx * k, oy + (n - lat) * k];
    const str = (p: P) => { const [x, y] = proj(p); return `${x.toFixed(1)},${y.toFixed(1)}`; };
    // Long tracks are thinned to about 400 points.
    const total = lines.reduce((m, l) => m + l.length, 0);
    const step = Math.max(1, Math.ceil(total / 400));
    const first = lines[0]?.[0], lastLine = lines[lines.length - 1], last = lastLine?.[lastLine.length - 1];
    return {
      hexes: rings.map((r) => r.map(str).join(' ')),
      lines: lines.map((l) => l.filter((_, i) => i % step === 0 || i === l.length - 1).map(str).join(' ')),
      start: first ? proj(first) : null, end: last ? proj(last) : null,
    };
  }, [cells, route, width, height]);
  if (!art) return null;
  return (
    <Svg width={width} height={height} accessibilityLabel={t("The flight's route over its hexes")}>
      {art.hexes.map((p, i) => <Polygon key={i} points={p} fill={colors.accent} fillOpacity={0.16} stroke={colors.accent} strokeOpacity={0.45} strokeWidth={1} />)}
      {art.lines.map((p, i) => <Polyline key={i} points={p} fill="none" stroke={colors.text} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />)}
      {art.start ? <Circle cx={art.start[0]} cy={art.start[1]} r={5} fill={colors.card} stroke={colors.text} strokeWidth={2.5} /> : null}
      {art.end ? <Circle cx={art.end[0]} cy={art.end[1]} r={5} fill={colors.accent} stroke={colors.card} strokeWidth={2} /> : null}
    </Svg>
  );
}
