/**
 * Alberta's outline and the places inside it that get no regions. Rough
 * outlines (a few km), good enough to place region centres; the regions
 * themselves are discs of hexes.
 */
type Pt = { lat: number; lon: number };
const ring = (pts: [number, number][]): Pt[] => pts.map(([lat, lon]) => ({ lat, lon }));

/** The province: 49°N to 60°N, 110°W, 120°W in the north and the Continental Divide in the south. */
export const ALBERTA: Pt[] = ring([
  [49.0, -110.005], [60.0, -110.005], [60.0, -120.0], [53.8, -120.0], [53.55, -119.65], [53.4, -119.25],
  [53.1, -118.75], [52.9, -118.45], [52.6, -118.25], [52.35, -117.85], [52.1, -117.4], [51.8, -116.95],
  [51.45, -116.35], [51.2, -116.05], [50.85, -115.7], [50.55, -115.35], [50.25, -115.15], [49.95, -114.75],
  [49.6, -114.65], [49.3, -114.4], [49.0, -114.07],
]);

/** Never a region here: national parks (flying low over them is restricted) and military ranges. */
export const NO_REGIONS: { name: string; polygon: Pt[] }[] = [
  { name: 'Banff National Park', polygon: ring([[52.25, -117.1], [52.1, -116.4], [51.75, -115.9], [51.4, -115.5], [51.12, -115.45], [50.85, -115.6], [50.9, -115.95], [51.2, -116.3], [51.6, -116.7], [52.0, -117.1]]) },
  { name: 'Jasper National Park', polygon: ring([[53.45, -118.4], [53.3, -117.65], [52.9, -117.3], [52.35, -116.95], [52.2, -117.3], [52.6, -117.9], [52.9, -118.45], [53.2, -119.0]]) },
  { name: 'Waterton Lakes National Park', polygon: ring([[49.2, -114.15], [49.2, -113.75], [49.0, -113.75], [49.0, -114.15]]) },
  { name: 'Wood Buffalo National Park', polygon: ring([[60.0, -115.0], [60.0, -111.5], [59.0, -111.3], [58.3, -111.9], [58.3, -113.4], [59.0, -115.0]]) },
  { name: 'Cold Lake Air Weapons Range', polygon: ring([[55.75, -111.1], [55.75, -110.0], [54.55, -110.0], [54.55, -111.1]]) },
  { name: 'CFB Suffield', polygon: ring([[50.75, -111.25], [50.75, -110.1], [50.15, -110.1], [50.15, -111.25]]) },
  { name: 'Wainwright training area', polygon: ring([[52.8, -111.2], [52.8, -110.8], [52.55, -110.8], [52.55, -111.2]]) },
];

/** Ray casting on lat/lon: fine at these sizes. */
export function insidePolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lon < ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon) inside = !inside;
  }
  return inside;
}
