import { polygonToCells } from 'h3-js';
import { gameConfig } from './config.ts';

export type Region = (typeof gameConfig.regions.areas)[number];
export type TitleStyle = keyof typeof gameConfig.regions.titles;

/** Hexes (H3 strings) whose centres fall inside a circular region. */
export function regionCells(r: Region, resolution: number = gameConfig.hex.resolution): string[] {
  const ring: [number, number][] = [];
  const latKm = 111.32, lonKm = 111.32 * Math.cos((r.lat * Math.PI) / 180);
  for (let i = 0; i < 48; i++) {
    const a = (2 * Math.PI * i) / 48;
    ring.push([r.lat + (r.radiusKm * Math.sin(a)) / latKm, r.lon + (r.radiusKm * Math.cos(a)) / lonKm]);
  }
  return polygonToCells(ring, resolution);
}

/** Title for a place (1-3) in the pilot's chosen form, or null. */
export function crownTitle(place: number, style: TitleStyle = 'neutral'): string | null {
  return gameConfig.regions.titles[style][place - 1] ?? null;
}

/** Monday 00:00Z of the week containing `ms` (weeks run Monday to Sunday, Zulu). */
export function weekStart(ms: number): number {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}
