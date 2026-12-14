/**
 * Shapes for the regions west of Winnipeg (Morgan, 14 Dec): Canada from
 * Winnipeg's longitude west, outside Alberta (which has its own, see
 * alberta.ts). Used only by scripts/make-regions-west.ts when it places
 * regions; the keep-out circles around cities, towered and airline airports
 * and military fields are in config (`regions.keepOut`), so scoring sees them too.
 */

/** Regions are centred west of this longitude (Winnipeg's airport, CYWG). */
export const WEST_OF_LON = -97.24;

/** Provinces and territories covered here (OurAirports iso_region codes). */
export const WEST_PROVINCES = ['CA-BC', 'CA-SK', 'CA-MB', 'CA-YT', 'CA-NT', 'CA-NU'] as const;

/**
 * No regions here: national parks (no landing, and noise-sensitive) and
 * military ranges. Rough circles around each; a region whose disc would reach
 * into one is left out.
 */
export const WEST_NO_REGIONS: readonly { name: string; lat: number; lon: number; km: number }[] = [
  // British Columbia
  { name: 'Yoho National Park', lat: 51.42, lon: -116.5, km: 22 },
  { name: 'Kootenay National Park', lat: 50.95, lon: -116.05, km: 28 },
  { name: 'Glacier National Park (BC)', lat: 51.3, lon: -117.5, km: 28 },
  { name: 'Mount Revelstoke National Park', lat: 51.05, lon: -118.1, km: 12 },
  { name: 'Pacific Rim National Park Reserve', lat: 49.0, lon: -125.6, km: 18 },
  { name: 'Gwaii Haanas National Park Reserve', lat: 52.45, lon: -131.45, km: 50 },
  { name: 'Nanoose Bay test range (CFMETR)', lat: 49.27, lon: -124.15, km: 6 },
  // Saskatchewan
  { name: 'Prince Albert National Park', lat: 53.95, lon: -106.4, km: 38 },
  { name: 'Grasslands National Park (West Block)', lat: 49.17, lon: -107.4, km: 22 },
  { name: 'Grasslands National Park (East Block)', lat: 49.05, lon: -106.55, km: 18 },
  { name: 'Primrose Lake Air Weapons Range', lat: 55.0, lon: -109.3, km: 60 },
  { name: 'Dundurn military area', lat: 51.75, lon: -106.5, km: 15 },
  // Manitoba
  { name: 'Riding Mountain National Park', lat: 50.85, lon: -100.2, km: 40 },
  { name: 'Shilo military range', lat: 49.75, lon: -99.6, km: 18 },
  // Yukon
  { name: 'Kluane National Park', lat: 60.6, lon: -139.4, km: 85 },
  { name: 'Ivvavik National Park', lat: 69.3, lon: -140.5, km: 70 },
  { name: 'Vuntut National Park', lat: 68.3, lon: -139.9, km: 50 },
  // Northwest Territories and Nunavut
  { name: 'Nahanni National Park Reserve', lat: 61.6, lon: -126.3, km: 90 },
  { name: "Nááts'ihch'oh National Park Reserve", lat: 62.9, lon: -128.6, km: 40 },
  { name: 'Wood Buffalo National Park (NWT part)', lat: 60.15, lon: -112.7, km: 50 },
  { name: 'Tuktut Nogait National Park', lat: 69.2, lon: -122.5, km: 60 },
  { name: 'Aulavik National Park', lat: 74.0, lon: -119.8, km: 60 },
];
