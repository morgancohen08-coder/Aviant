/** Current season (Zulu month, YYYY-MM). */
export const currentSeason = (now = new Date()) => now.toISOString().slice(0, 7);

/** A date (YYYY-MM-DD, Zulu) inside the current week, for weekly standings. */
export const today = (now = new Date()) => now.toISOString().slice(0, 10);

export const fmtDate = (iso: string | null) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}Z` : '');

/** The season (YYYY-MM) n months before or after another. */
export function shiftSeason(season: string, n: number): string {
  const [y, m] = season.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
