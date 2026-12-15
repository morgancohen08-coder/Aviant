/** Web: fetched once from the site (packed small, see packRunways). */
export const loadRunwayRows = (): Promise<string> => fetch('/runways.json').then((r) => r.json()).then((j: { rows: string }) => j.rows);
