/**
 * Instagram-story share cards (1080×1920): a flight's new ground, a board
 * position or crown, or a milestone. Drawn entirely in SVG so the same card
 * is exported as a PNG on phones and in the browser.
 *
 * Privacy: only what the pilot chooses to share. No route line, no times, no
 * registration; the flight card shows its hexes as a shape, without a basemap.
 *
 * Layout keeps everything inside Instagram's safe area (about 250 px clear at
 * the top and bottom, where the app draws its own bars) with 110 px sides.
 * Styles: theme sky, midnight, sunset, paper (light) and clear (transparent
 * background, a sticker to lay over your own photo).
 */
import { cellsToGeoJSON, type Emblem as EmblemT } from '@airspace/core';
import type React from 'react';
import { Defs, G, LinearGradient, Polygon, Rect, Stop, Svg, Text as SvgText } from 'react-native-svg';
import { APP_NAME } from '../brand';
import { heroGradient } from '../theme';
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

export type StoryStyle = 'sky' | 'midnight' | 'sunset' | 'paper' | 'clear';
interface Look { bg: string[] | null; ink: string; soft: number; grid: number; shadow: boolean; tone: Record<'new' | 'taken' | 'known', string>; hexStroke: string; ring: string }
export const STORY_STYLES: { id: StoryStyle; label: string; swatch: string[] }[] = [
  { id: 'sky', label: 'Sky', swatch: [] },
  { id: 'midnight', label: 'Midnight', swatch: ['#0B1230', '#1C2B6B'] },
  { id: 'sunset', label: 'Sunset', swatch: ['#FF7A59', '#C2348A'] },
  { id: 'paper', label: 'Paper', swatch: ['#FFFFFF', '#EEF2FA'] },
  { id: 'clear', label: 'Clear', swatch: [] },
];
function look(style: StoryStyle): Look {
  const warm = { new: '#FFC83D', taken: '#FF6A4D', known: 'rgba(255,255,255,0.55)' };
  switch (style) {
    case 'midnight': return { bg: ['#060B22', '#0B1230', '#1C2B6B'], ink: '#FFFFFF', soft: 0.82, grid: 0.06, shadow: false, tone: { ...warm, new: '#5EE6FF' }, hexStroke: '#060B22', ring: '#FFFFFF' };
    case 'sunset': return { bg: ['#FFB25B', '#FF7A59', '#C2348A', '#5B2A86'], ink: '#FFFFFF', soft: 0.9, grid: 0.08, shadow: false, tone: { ...warm, new: '#FFF2A8' }, hexStroke: '#5B2A86', ring: '#FFFFFF' };
    case 'paper': return { bg: ['#FFFFFF', '#F3F6FC'], ink: '#101828', soft: 0.75, grid: 0.05, shadow: false, tone: { new: '#1A5CFF', taken: '#E0336B', known: 'rgba(16,24,40,0.25)' }, hexStroke: '#FFFFFF', ring: '#FFFFFF' };
    case 'clear': return { bg: null, ink: '#FFFFFF', soft: 0.95, grid: 0, shadow: true, tone: { ...warm, known: 'rgba(255,255,255,0.75)' }, hexStroke: 'rgba(0,0,0,0.55)', ring: '#FFFFFF' };
    default: return { bg: heroGradient(), ink: '#FFFFFF', soft: 0.88, grid: 0.08, shadow: false, tone: warm, hexStroke: '#1B1150', ring: '#FFFFFF' };
  }
}

const W = 1080, H = 1920;
/** Exported images use the system sans-serif (SVG would otherwise fall back to a serif). */
const FONT = 'Helvetica Neue, Helvetica, Arial, sans-serif';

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

/** Text with an optional soft shadow (for the clear style over any photo). */
function T({ shadow, ...p }: React.ComponentProps<typeof SvgText> & { shadow: boolean }) {
  return (
    <>
      {shadow ? <SvgText {...p} x={Number(p.x) + 3} y={Number(p.y) + 4} fill="#000000" opacity={0.45} /> : null}
      <SvgText {...p} />
    </>
  );
}

export default function StoryCard({ story, width = 270, style = 'sky' }: { story: Story; width?: number; style?: StoryStyle }) {
  const L = look(style);
  const sh = L.shadow;
  const shape = story.cells?.length ? hexShape(story.cells, { x: 150, y: 700, w: 780, h: 560 }) : [];
  const headSize = story.headline.length > 8 ? 140 : 190;
  return (
    <Svg width={width} height={(width * H) / W} viewBox={`0 0 ${W} ${H}`}>
      {L.bg ? (
        <>
          <Defs>
            <LinearGradient id="sky" x1="0" y1="0" x2="0.35" y2="1">
              {L.bg.map((c, i) => <Stop key={c + i} offset={i / (L.bg!.length - 1)} stopColor={c} />)}
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={W} height={H} fill="url(#sky)" />
        </>
      ) : null}
      {/* Faint hex grid texture. */}
      {L.grid ? (
        <G opacity={L.grid}>
          {Array.from({ length: 9 }, (_, row) => Array.from({ length: 6 }, (_, col) => {
            const cx = col * 210 + (row % 2 ? 105 : 0), cy = row * 182 + 120, r = 100;
            const pts = Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + (k * Math.PI) / 3; return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`; }).join(' ');
            return <Polygon key={`${row}-${col}`} points={pts} fill="none" stroke={L.ink} strokeWidth={4} />;
          }))}
        </G>
      ) : null}
      <T shadow={sh} fontFamily={FONT} x={110} y={330} fill={L.ink} fontSize={40} fontWeight="800" letterSpacing={6} opacity={L.soft}>{story.kicker.toUpperCase()}</T>
      <T shadow={sh} fontFamily={FONT} x={104} y={330 + headSize * 0.95} fill={L.ink} fontSize={headSize} fontWeight="900">{story.headline}</T>
      <T shadow={sh} fontFamily={FONT} x={110} y={330 + headSize * 0.95 + 80} fill={L.ink} fontSize={54} fontWeight="700" opacity={L.soft}>{story.subtitle}</T>
      {shape.length ? (
        <G>{shape.map((p, i) => <Polygon key={i} points={p.points} fill={L.tone[p.tone]} stroke={L.hexStroke} strokeWidth={3} strokeLinejoin="round" />)}</G>
      ) : (
        <G><EmblemShapes emblem={story.pilot.emblem} name={story.pilot.name} x={315} y={720} size={450} ring={L.ring} /></G>
      )}
      <G>
        {story.stats.slice(0, 3).map((s, i) => (
          <G key={s.label} transform={`translate(${110 + i * 300} 1400)`}>
            <T shadow={sh} fontFamily={FONT} x={0} y={0} fill={L.ink} fontSize={88} fontWeight="900">{s.value}</T>
            <T shadow={sh} fontFamily={FONT} x={0} y={52} fill={L.ink} fontSize={34} fontWeight="700" opacity={L.soft}>{s.label}</T>
          </G>
        ))}
      </G>
      <G transform="translate(110 1530)">
        <EmblemShapes emblem={story.pilot.emblem} name={story.pilot.name} size={110} ring={L.ring} />
        <T shadow={sh} fontFamily={FONT} x={140} y={52} fill={L.ink} fontSize={46} fontWeight="800">{story.pilot.name}</T>
        <T shadow={sh} fontFamily={FONT} x={140} y={100} fill={L.ink} fontSize={30} fontWeight="600" opacity={L.soft}>{`${APP_NAME} · a game for pilots, not for navigation`}</T>
      </G>
    </Svg>
  );
}
