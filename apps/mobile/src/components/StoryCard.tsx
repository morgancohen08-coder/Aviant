/**
 * Instagram-story share cards (1080×1920): a flight's new ground, a board
 * position or crown, or a milestone. Drawn entirely in SVG so the same card
 * is exported as a PNG on phones and in the browser.
 *
 * Privacy: only what the pilot chooses to share. A flight card draws the route
 * flown (like a run on Strava) over its hexes, with a "Show route" switch in the
 * share preview; never a basemap, place names, times or the registration.
 *
 * Layout keeps everything inside Instagram's safe area (about 250 px clear at
 * the top and bottom, where the app draws its own bars) with 150 px sides, and
 * long lines shrink to fit between them.
 * Styles: theme sky, midnight, sunset, paper (light) and clear (transparent
 * background, a sticker to lay over your own photo).
 */
import { cellsToGeoJSON, type Emblem as EmblemT } from '@airspace/core';
import type React from 'react';
import { Circle, Defs, G, LinearGradient, Polygon, Polyline, Rect, Stop, Svg, Text as SvgText } from 'react-native-svg';
import { APP_NAME } from '../brand';
import { heroGradient } from '../theme';
import { EmblemShapes } from './Emblem';
import { N_, t } from '../lib/i18n';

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
  /** The route flown ([lon, lat] lines), drawn big like a run on Strava when the pilot chooses to show it. No map underneath. */
  route?: [number, number][][];
  pilot: { name: string; emblem: EmblemT };
}

export type StoryStyle = 'sky' | 'midnight' | 'sunset' | 'paper' | 'clear';
interface Look { bg: string[] | null; ink: string; soft: number; grid: number; shadow: boolean; tone: Record<'new' | 'taken' | 'known', string>; hexStroke: string; ring: string }
export const STORY_STYLES: { id: StoryStyle; label: string; swatch: string[] }[] = [
  { id: 'sky', label: N_('Sky'), swatch: [] },
  { id: 'midnight', label: N_('Midnight'), swatch: ['#0B1230', '#1C2B6B'] },
  { id: 'sunset', label: N_('Sunset'), swatch: ['#FF7A59', '#C2348A'] },
  { id: 'paper', label: N_('Paper'), swatch: ['#FFFFFF', '#EEF2FA'] },
  { id: 'clear', label: N_('Clear'), swatch: [] },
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
/** Side margin: Instagram's safe area is about 110 px; a wider margin keeps text clear of the edge. */
const M = 150, CW = W - 2 * M;
/** Exported images use the system sans-serif (SVG would otherwise fall back to a serif). */
const FONT = 'Helvetica Neue, Helvetica, Arial, sans-serif';

type Box = { x: number; y: number; w: number; h: number };
/** Equirectangular with the latitude squeeze, fitted and centred in the box. */
function projector(points: [number, number][], box: Box): ((p: [number, number]) => [number, number]) | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [lon, lat] of points) { w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat); }
  if (!Number.isFinite(w)) return null;
  const kx = Math.cos(((s + n) / 2) * Math.PI / 180);
  const gw = Math.max((e - w) * kx, 1e-6), gh = Math.max(n - s, 1e-6);
  const scale = Math.min(box.w / gw, box.h / gh);
  const ox = box.x + (box.w - gw * scale) / 2, oy = box.y + (box.h - gh * scale) / 2;
  return ([lon, lat]) => [ox + (lon - w) * kx * scale, oy + (n - lat) * scale];
}
const pt = ([x, y]: [number, number]) => `${x.toFixed(1)},${y.toFixed(1)}`;

/** Hexes (and the route, if shown) in one shared projection so they line up. */
function drawing(story: Story, box: Box, withRoute: boolean) {
  const rings = (story.cells ?? []).map((c) => ({ ...c, ring: cellsToGeoJSON([c.cell]).features[0]!.geometry.coordinates[0] as [number, number][] }));
  const route = withRoute ? (story.route ?? []).filter((l) => l.length > 1) : [];
  const all = [...rings.flatMap((r) => r.ring), ...route.flat()];
  const proj = projector(all, box);
  if (!proj) return { hexes: [], lines: [] as string[], start: null, end: null };
  // Thin long tracks so the SVG stays light (about 800 points in all).
  const total = route.reduce((n, l) => n + l.length, 0);
  const step = Math.max(1, Math.ceil(total / 800));
  const lines = route.map((l) => l.filter((_, i) => i % step === 0 || i === l.length - 1).map((p) => pt(proj(p))).join(' '));
  const first = route[0]?.[0], lastLine = route[route.length - 1], last = lastLine?.[lastLine.length - 1];
  return {
    hexes: rings.map((r) => ({ tone: r.tone, points: r.ring.map((p) => pt(proj(p))).join(' ') })),
    lines,
    start: first ? proj(first) : null,
    end: last ? proj(last) : null,
  };
}

/** Rough width of bold sans text, to shrink a line until it fits between the margins. */
const fit = (text: string, size: number, max: number, k = 0.58) => Math.min(size, max / Math.max(1, text.length * k));

/** Text with an optional soft shadow (for the clear style over any photo). */
function T({ shadow, ...p }: React.ComponentProps<typeof SvgText> & { shadow: boolean }) {
  return (
    <>
      {shadow ? <SvgText {...p} x={Number(p.x) + 3} y={Number(p.y) + 4} fill="#000000" opacity={0.45} /> : null}
      <SvgText {...p} />
    </>
  );
}

export default function StoryCard({ story, width = 270, style = 'sky', showRoute = true }: { story: Story; width?: number; style?: StoryStyle; showRoute?: boolean }) {
  const L = look(style);
  const sh = L.shadow;
  const withRoute = showRoute && !!story.route?.length;
  const art = drawing(story, withRoute ? { x: M - 20, y: 610, w: CW + 40, h: 640 } : { x: M, y: 700, w: CW, h: 560 }, withRoute);
  const headSize = fit(story.headline, story.headline.length > 8 ? 140 : 180, CW, 0.6);
  const kickSize = fit(story.kicker.toUpperCase(), 40, CW, 0.78);
  const subSize = fit(story.subtitle, 54, CW, 0.56);
  const routeInk = style === 'paper' ? '#1A5CFF' : '#FFFFFF';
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
      <T shadow={sh} fontFamily={FONT} x={M} y={330} fill={L.ink} fontSize={kickSize} fontWeight="800" letterSpacing={6} opacity={L.soft}>{story.kicker.toUpperCase()}</T>
      <T shadow={sh} fontFamily={FONT} x={M - 6} y={330 + headSize * 0.95} fill={L.ink} fontSize={headSize} fontWeight="900">{story.headline}</T>
      <T shadow={sh} fontFamily={FONT} x={M} y={330 + headSize * 0.95 + 80} fill={L.ink} fontSize={subSize} fontWeight="700" opacity={L.soft}>{story.subtitle}</T>
      {art.hexes.length || art.lines.length ? (
        <G>
          {/* With the route shown, the hexes step back so the line leads. */}
          <G opacity={withRoute ? 0.45 : 1}>
            {art.hexes.map((p, i) => <Polygon key={i} points={p.points} fill={L.tone[p.tone]} stroke={L.hexStroke} strokeWidth={3} strokeLinejoin="round" />)}
          </G>
          {art.lines.map((d, i) => (
            <G key={`r${i}`}>
              <Polyline points={d} fill="none" stroke={sh || style === 'paper' ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.18)'} strokeWidth={30} strokeLinecap="round" strokeLinejoin="round" />
              <Polyline points={d} fill="none" stroke={routeInk} strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" />
            </G>
          ))}
          {art.start ? <Circle cx={art.start[0]} cy={art.start[1]} r={20} fill={L.tone.new} stroke={routeInk} strokeWidth={8} /> : null}
          {art.end ? <Circle cx={art.end[0]} cy={art.end[1]} r={20} fill={routeInk} stroke={L.tone.taken} strokeWidth={8} /> : null}
        </G>
      ) : (
        <G><EmblemShapes emblem={story.pilot.emblem} name={story.pilot.name} x={315} y={720} size={450} ring={L.ring} /></G>
      )}
      <G>
        {story.stats.slice(0, 3).map((s, i) => (
          <G key={s.label} transform={`translate(${M + i * (CW / 3)} 1400)`}>
            <T shadow={sh} fontFamily={FONT} x={0} y={0} fill={L.ink} fontSize={fit(s.value, 84, CW / 3 - 30, 0.6)} fontWeight="900">{s.value}</T>
            <T shadow={sh} fontFamily={FONT} x={0} y={50} fill={L.ink} fontSize={fit(s.label, 32, CW / 3 - 30, 0.55)} fontWeight="700" opacity={L.soft}>{s.label}</T>
          </G>
        ))}
      </G>
      <G transform={`translate(${M} 1530)`}>
        <EmblemShapes emblem={story.pilot.emblem} name={story.pilot.name} size={104} ring={L.ring} />
        <T shadow={sh} fontFamily={FONT} x={132} y={50} fill={L.ink} fontSize={fit(story.pilot.name, 44, CW - 140, 0.6)} fontWeight="800">{story.pilot.name}</T>
        <T shadow={sh} fontFamily={FONT} x={132} y={94} fill={L.ink} fontSize={28} fontWeight="600" opacity={L.soft}>{APP_NAME}</T>
      </G>
    </Svg>
  );
}
