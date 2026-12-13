/**
 * Instagram-story share cards (1080×1920): a flight's new ground, a board
 * position or crown, or a milestone. Drawn entirely in SVG so the same card
 * is exported as a PNG on phones and in the browser.
 *
 * Privacy: only what the pilot chooses to share. No route line, no times, no
 * registration; the flight card shows its hexes as a shape, without a basemap.
 */
import { cellsToGeoJSON, type Emblem as EmblemT } from '@airspace/core';
import { Defs, G, LinearGradient, Polygon, Rect, Stop, Svg, Text as SvgText } from 'react-native-svg';
import { APP_NAME } from '../brand';
import { dusk } from '../theme';
import { EmblemShapes } from './Emblem';

export interface Story {
  kind: 'flight' | 'rank' | 'milestone';
  /** Small line above the headline, e.g. "NEW GROUND" or "DECEMBER 2026 · CYBW". */
  kicker: string;
  /** The big line, e.g. "72 hexes" or "#1". */
  headline: string;
  /** Under the headline, e.g. "Hex-days held" or a crown title. */
  subtitle: string;
  stats: { label: string; value: string }[];
  /** H3 cells (hex strings) to draw as the flight's shape. */
  cells?: { cell: string; tone: 'new' | 'taken' | 'known' }[];
  pilot: { name: string; emblem: EmblemT };
}

const W = 1080, H = 1920;
/** Exported images use the system sans-serif (SVG would otherwise fall back to a serif). */
const FONT = 'Helvetica Neue, Helvetica, Arial, sans-serif';
const TONE = { new: '#FFC83D', taken: '#FF6A4D', known: 'rgba(255,255,255,0.55)' };

function hexShape(cells: NonNullable<Story['cells']>, box: { x: number; y: number; w: number; h: number }) {
  const rings = cells.map((c) => ({ ...c, ring: cellsToGeoJSON([c.cell]).features[0]!.geometry.coordinates[0] as [number, number][] }));
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const r of rings) for (const [lon, lat] of r.ring) { w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat); }
  if (!Number.isFinite(w)) return [];
  // Equirectangular with the latitude squeeze, fitted and centred in the box.
  const kx = Math.cos(((s + n) / 2) * Math.PI / 180);
  const gw = (e - w) * kx, gh = n - s;
  const scale = Math.min(box.w / gw, box.h / gh);
  const ox = box.x + (box.w - gw * scale) / 2, oy = box.y + (box.h - gh * scale) / 2;
  return rings.map((r) => ({
    tone: r.tone,
    points: r.ring.map(([lon, lat]) => `${(ox + (lon - w) * kx * scale).toFixed(1)},${(oy + (n - lat) * scale).toFixed(1)}`).join(' '),
  }));
}

export default function StoryCard({ story, width = 270 }: { story: Story; width?: number }) {
  const shape = story.cells?.length ? hexShape(story.cells, { x: 120, y: 760, w: 840, h: 640 }) : [];
  return (
    <Svg width={width} height={(width * H) / W} viewBox={`0 0 ${W} ${H}`}>
      <Defs>
        <LinearGradient id="sky" x1="0" y1="0" x2="0.35" y2="1">
          {dusk.map((c, i) => <Stop key={c} offset={i / (dusk.length - 1)} stopColor={c} />)}
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={W} height={H} fill="url(#sky)" />
      {/* Faint hex grid texture across the sky. */}
      <G opacity={0.08}>
        {Array.from({ length: 9 }, (_, row) => Array.from({ length: 6 }, (_, col) => {
          const cx = col * 210 + (row % 2 ? 105 : 0), cy = row * 182 + 120, r = 100;
          const pts = Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + (k * Math.PI) / 3; return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`; }).join(' ');
          return <Polygon key={`${row}-${col}`} points={pts} fill="none" stroke="#FFFFFF" strokeWidth={4} />;
        }))}
      </G>
      <SvgText fontFamily={FONT} x={96} y={210} fill="#FFFFFF" fontSize={44} fontWeight="800" letterSpacing={6}>{story.kicker.toUpperCase()}</SvgText>
      <SvgText fontFamily={FONT} x={90} y={420} fill="#FFFFFF" fontSize={story.headline.length > 8 ? 150 : 210} fontWeight="900">{story.headline}</SvgText>
      <SvgText fontFamily={FONT} x={96} y={520} fill="#FFFFFF" fontSize={58} fontWeight="700" opacity={0.92}>{story.subtitle}</SvgText>
      {shape.length ? (
        <G>{shape.map((p, i) => <Polygon key={i} points={p.points} fill={TONE[p.tone]} stroke="#1B1150" strokeWidth={3} strokeLinejoin="round" />)}</G>
      ) : (
        <G opacity={0.95}><EmblemShapes emblem={story.pilot.emblem} name={story.pilot.name} x={290} y={720} size={500} ring="#FFFFFF" /></G>
      )}
      <G>
        {story.stats.slice(0, 3).map((s, i) => (
          <G key={s.label} transform={`translate(${96 + i * 310} 1500)`}>
            <SvgText fontFamily={FONT} x={0} y={0} fill="#FFFFFF" fontSize={96} fontWeight="900">{s.value}</SvgText>
            <SvgText fontFamily={FONT} x={0} y={56} fill="#FFFFFF" fontSize={36} fontWeight="700" opacity={0.85}>{s.label}</SvgText>
          </G>
        ))}
      </G>
      <G transform="translate(96 1690)">
        <EmblemShapes emblem={story.pilot.emblem} name={story.pilot.name} size={120} ring="#FFFFFF" />
        <SvgText fontFamily={FONT} x={150} y={58} fill="#FFFFFF" fontSize={50} fontWeight="800">{story.pilot.name}</SvgText>
        <SvgText fontFamily={FONT} x={150} y={108} fill="#FFFFFF" fontSize={34} fontWeight="600" opacity={0.85}>{`${APP_NAME} · a game for pilots, not for navigation`}</SvgText>
      </G>
    </Svg>
  );
}
