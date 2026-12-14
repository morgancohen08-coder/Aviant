/**
 * Thousands of generated regions and keep-out zones are kept as compact text,
 * one per line, so the app's bundle stays small:
 *   regions:   name|lat|lon[|id]   (id only when it isn't the name's slug)
 *   keep-outs: name|lat|lon|km
 */
export type PackedArea = { id: string; name: string; lat: number; lon: number; km: number };

/** The id a region gets from its name: lower case, accents dropped, words joined by hyphens. */
export function areaSlug(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function unpackAreas(text: string, km: number): PackedArea[] {
  const out: PackedArea[] = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [name, lat, lon, id] = line.split('|');
    out.push({ id: id || areaSlug(name!), name: name!, lat: Number(lat), lon: Number(lon), km });
  }
  return out;
}

export function packAreas(areas: readonly PackedArea[]): string {
  return areas.map((a) => [a.name, a.lat, a.lon, ...(a.id === areaSlug(a.name) ? [] : [a.id])].join('|')).join('\n');
}

export function unpackZones(text: string): { name: string; lat: number; lon: number; km: number }[] {
  return text.split('\n').filter(Boolean).map((line) => {
    const [name, lat, lon, km] = line.split('|');
    return { name: name!, lat: Number(lat), lon: Number(lon), km: Number(km) };
  });
}

export function packZones(zones: readonly { name: string; lat: number; lon: number; km: number }[]): string {
  return zones.map((z) => [z.name, z.lat, z.lon, z.km].join('|')).join('\n');
}
