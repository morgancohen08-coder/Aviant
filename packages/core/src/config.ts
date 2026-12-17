/**
 * Every tunable game value lives here. Scored flights record CONFIG_VERSION,
 * so a month can be re-scored fairly after a change.
 *
 * Safety rule: none of these values may reward speed, altitude, low flying,
 * long duty days or flying in a short time window. Speed and altitude are
 * used only to reject tracks that cannot be a GA flight.
 */
import { ALBERTA_AREAS } from './regions-alberta.ts';
import { WEST_AREAS } from './regions-west.ts';
import { CANADA_AREAS, CANADA_KEEP_OUT } from './regions-canada.ts';
import { US_AREAS, US_KEEP_OUT } from './regions-us.ts';

type Area = { id: string; name: string; lat: number; lon: number; km: number };
/** The first eight regions around Calgary (Morgan's), kept as they are. */
export const CALGARY_AREAS: readonly Area[] = [
  { id: 'carstairs', name: 'Crossfield', lat: 51.42, lon: -114.06, km: 13 },
  { id: 'beiseker', name: 'Beiseker', lat: 51.38, lon: -113.55, km: 13 },
  { id: 'strathmore', name: 'Strathmore', lat: 51.05, lon: -113.4, km: 13 },
  { id: 'blackie', name: 'Blackie', lat: 50.66, lon: -113.62, km: 10 },
  { id: 'okotoks', name: 'Okotoks', lat: 50.68, lon: -113.98, km: 10 },
  { id: 'longview', name: 'Longview', lat: 50.6, lon: -114.32, km: 10 },
  { id: 'bragg-creek', name: 'Elbow Springs', lat: 50.94, lon: -114.6, km: 12 },
  { id: 'nw-practice', name: 'Cochrane', lat: 51.27, lon: -114.56, km: 12 },
];
/** Regions within 300 NM of Springbank outside Alberta. */
export const NEIGHBOUR_AREAS: readonly Area[] = [
  // British Columbia.
  { id: 'golden', name: 'Golden', lat: 51.3, lon: -116.97, km: 13 },
  { id: 'invermere', name: 'Invermere', lat: 50.51, lon: -116.03, km: 13 },
  { id: 'sparwood', name: 'Sparwood', lat: 49.73, lon: -114.88, km: 12 },
  { id: 'creston', name: 'Creston', lat: 49.1, lon: -116.51, km: 12 },
  { id: 'nelson', name: 'Nelson', lat: 49.49, lon: -117.29, km: 12 },
  { id: 'nakusp', name: 'Nakusp', lat: 50.24, lon: -117.8, km: 12 },
  { id: 'revelstoke', name: 'Revelstoke', lat: 50.99, lon: -118.2, km: 12 },
  { id: 'salmon-arm', name: 'Salmon Arm', lat: 50.7, lon: -119.28, km: 13 },
  { id: 'vernon', name: 'Vernon', lat: 50.27, lon: -119.27, km: 12 },
  { id: 'grand-forks', name: 'Grand Forks', lat: 49.03, lon: -118.44, km: 12 },
  // Saskatchewan.
  { id: 'kindersley', name: 'Kindersley', lat: 51.47, lon: -109.17, km: 15 },
  { id: 'leader', name: 'Leader', lat: 50.89, lon: -109.54, km: 14 },
  { id: 'maple-creek', name: 'Maple Creek', lat: 49.91, lon: -109.48, km: 14 },
  { id: 'swift-current', name: 'Swift Current', lat: 50.29, lon: -107.8, km: 14 },
  { id: 'rosetown', name: 'Rosetown', lat: 51.55, lon: -107.99, km: 14 },
  { id: 'biggar', name: 'Biggar', lat: 52.06, lon: -107.98, km: 14 },
  { id: 'unity', name: 'Unity', lat: 52.44, lon: -109.16, km: 14 },
  // Montana and Idaho.
  { id: 'cut-bank', name: 'Cut Bank', lat: 48.63, lon: -112.33, km: 14 },
  { id: 'shelby', name: 'Shelby', lat: 48.51, lon: -111.86, km: 13 },
  { id: 'conrad', name: 'Conrad', lat: 48.17, lon: -111.95, km: 13 },
  { id: 'choteau', name: 'Choteau', lat: 47.81, lon: -112.18, km: 13 },
  { id: 'chester', name: 'Chester', lat: 48.51, lon: -110.97, km: 13 },
  { id: 'havre', name: 'Havre', lat: 48.55, lon: -109.68, km: 14 },
  { id: 'fort-benton', name: 'Fort Benton', lat: 47.82, lon: -110.67, km: 13 },
  { id: 'eureka', name: 'Eureka', lat: 48.88, lon: -115.05, km: 12 },
  { id: 'libby', name: 'Libby', lat: 48.39, lon: -115.55, km: 12 },
  { id: 'polson', name: 'Polson', lat: 47.69, lon: -114.16, km: 13 },
  { id: 'thompson-falls', name: 'Thompson Falls', lat: 47.6, lon: -115.35, km: 12 },
  { id: 'bonners-ferry', name: 'Bonners Ferry', lat: 48.69, lon: -116.32, km: 12 },
  { id: 'sandpoint', name: 'Sandpoint', lat: 48.28, lon: -116.55, km: 12 },
];

/**
 * Never in any region: busy airspace where a game shouldn't add traffic
 * (towered or airline airports, cities, military fields). Circles (centre
 * and radius in km), placed by hand; the generated ones for the rest of
 * Canada and the US are added in `regions.keepOut`.
 */
export const BASE_KEEP_OUT: readonly { name: string; lat: number; lon: number; km: number }[] = [
    { name: 'Calgary (CYYC) control zone and the city', lat: 51.1315, lon: -114.0103, km: 20 },
    { name: 'Springbank (CYBW) and its circuits', lat: 51.1031, lon: -114.374, km: 9 },
    { name: 'Okotoks Air Park (CFX2) circuits', lat: 50.7353, lon: -113.9336, km: 4 },
    { name: 'Red Deer (CYQF) and the city', lat: 52.23, lon: -113.85, km: 15 },
    { name: 'Edmonton International (CYEG)', lat: 53.3097, lon: -113.58, km: 15 },
    { name: 'Edmonton and its suburbs', lat: 53.54, lon: -113.49, km: 25 },
    { name: 'Villeneuve (CZVL), Spruce Grove and Stony Plain', lat: 53.6, lon: -113.88, km: 12 },
    { name: 'Fort McMurray (CYMM) and the city', lat: 56.69, lon: -111.3, km: 15 },
    { name: 'Lethbridge (CYQL) and the city', lat: 49.66, lon: -112.82, km: 14 },
    { name: 'Medicine Hat (CYXH) and the city', lat: 50.02, lon: -110.7, km: 13 },
    { name: 'Lloydminster (CYLL) and the city', lat: 53.29, lon: -110.02, km: 12 },
    { name: 'Cold Lake (CYOD) military field', lat: 54.405, lon: -110.279, km: 25 },
    { name: 'Grande Prairie (CYQU) and the city', lat: 55.17, lon: -118.83, km: 14 },
    { name: 'Cranbrook (CYXC)', lat: 49.6108, lon: -115.782, km: 10 },
    { name: 'Castlegar (CYCG)', lat: 49.2964, lon: -117.632, km: 10 },
    { name: 'Kelowna (CYLW) and the city', lat: 49.92, lon: -119.42, km: 18 },
    { name: 'Penticton (CYYF)', lat: 49.4631, lon: -119.602, km: 10 },
    { name: 'Kamloops (CYKA) and the city', lat: 50.69, lon: -120.38, km: 14 },
    { name: 'Saskatoon (CYXE) and the city', lat: 52.15, lon: -106.67, km: 18 },
    // West of Winnipeg (Morgan, 14 Dec): towered and airline airports, cities and military fields.
    { name: 'Vancouver, the Lower Mainland and its airports (CYVR, CZBB, CYPK, CYNJ)', lat: 49.2, lon: -122.95, km: 40 },
    { name: 'Abbotsford (CYXX) and the city', lat: 49.04, lon: -122.33, km: 12 },
    { name: 'Chilliwack', lat: 49.16, lon: -121.95, km: 8 },
    { name: 'Victoria (CYYJ), Esquimalt and the city', lat: 48.55, lon: -123.42, km: 22 },
    { name: 'Nanaimo (CYCD) and the city', lat: 49.13, lon: -123.92, km: 12 },
    { name: 'Comox (CYQQ) military field', lat: 49.71, lon: -124.89, km: 12 },
    { name: 'Campbell River (CYBL)', lat: 49.97, lon: -125.25, km: 9 },
    { name: 'Powell River (CYPW)', lat: 49.84, lon: -124.52, km: 8 },
    { name: 'Port Hardy (CYZT)', lat: 50.68, lon: -127.37, km: 8 },
    { name: 'Prince George (CYXS) and the city', lat: 53.9, lon: -122.74, km: 15 },
    { name: 'Quesnel (CYQZ)', lat: 53.0, lon: -122.5, km: 9 },
    { name: 'Williams Lake (CYWL)', lat: 52.15, lon: -122.09, km: 9 },
    { name: 'Fort St. John (CYXJ)', lat: 56.24, lon: -120.79, km: 10 },
    { name: 'Fort Nelson (CYYE)', lat: 58.83, lon: -122.6, km: 8 },
    { name: 'Smithers (CYYD)', lat: 54.8, lon: -127.18, km: 8 },
    { name: 'Terrace (CYXT) and Kitimat road', lat: 54.5, lon: -128.6, km: 10 },
    { name: 'Prince Rupert (CYPR)', lat: 54.3, lon: -130.4, km: 10 },
    { name: 'Sandspit (CYZP)', lat: 53.25, lon: -131.81, km: 7 },
    { name: 'Masset (CZMT)', lat: 54.03, lon: -132.13, km: 7 },
    { name: 'Regina (CYQR) and the city', lat: 50.45, lon: -104.62, km: 18 },
    { name: 'Moose Jaw (CYMJ) military field and the city', lat: 50.36, lon: -105.56, km: 14 },
    { name: 'Prince Albert (CYPA) and the city', lat: 53.2, lon: -105.73, km: 12 },
    { name: 'North Battleford', lat: 52.77, lon: -108.28, km: 8 },
    { name: 'Yorkton', lat: 51.23, lon: -102.46, km: 8 },
    { name: 'Estevan', lat: 49.14, lon: -102.99, km: 7 },
    { name: 'La Ronge (CYVC)', lat: 55.12, lon: -105.28, km: 8 },
    { name: 'Winnipeg (CYWG) and the city', lat: 49.88, lon: -97.2, km: 30 },
    { name: 'Portage la Prairie and Southport (CYPG)', lat: 49.93, lon: -98.29, km: 12 },
    { name: 'Brandon (CYBR) and the city', lat: 49.86, lon: -99.95, km: 12 },
    { name: 'Dauphin (CYDN)', lat: 51.11, lon: -100.05, km: 8 },
    { name: 'The Pas (CYQD) and the town', lat: 53.88, lon: -101.15, km: 12 },
    { name: 'Flin Flon', lat: 54.7, lon: -101.75, km: 8 },
    { name: 'Thompson (CYTH) and the city', lat: 55.77, lon: -97.86, km: 10 },
    { name: 'Whitehorse (CYXY) and the city', lat: 60.72, lon: -135.07, km: 14 },
    { name: 'Dawson City (CYDA)', lat: 64.05, lon: -139.2, km: 8 },
    { name: 'Watson Lake (CYQH)', lat: 60.11, lon: -128.8, km: 8 },
    { name: 'Yellowknife (CYZF) and the city', lat: 62.46, lon: -114.4, km: 14 },
    { name: 'Hay River (CYHY)', lat: 60.83, lon: -115.78, km: 10 },
    { name: 'Fort Smith (CYSM)', lat: 60.01, lon: -111.93, km: 9 },
    { name: 'Fort Simpson (CYFS)', lat: 61.8, lon: -121.25, km: 8 },
    { name: 'Norman Wells (CYVQ)', lat: 65.28, lon: -126.8, km: 8 },
    { name: 'Inuvik (CYEV)', lat: 68.33, lon: -133.6, km: 10 },
    { name: 'Cambridge Bay (CYCB)', lat: 69.11, lon: -105.1, km: 8 },
    { name: 'Kugluktuk (CYCO)', lat: 67.82, lon: -115.14, km: 8 },
    { name: 'Kalispell (KGPI)', lat: 48.3105, lon: -114.256, km: 10 },
    { name: 'Great Falls (KGTF), Malmstrom and the city', lat: 47.5, lon: -111.3, km: 20 },
    { name: 'Missoula (KMSO)', lat: 46.9158, lon: -114.091, km: 10 },
    { name: 'Helena (KHLN)', lat: 46.6068, lon: -111.983, km: 10 },
    { name: 'Spokane and its airports', lat: 47.66, lon: -117.43, km: 25 },
];

export const gameConfig = {
  version: '2026-12-17.1',
  appName: 'Airspace', // placeholder name, change here only

  hex: {
    /** H3 resolution for both maps. Res 7 is about 5.2 km² per hex (edge about 1.4 km). */
    resolution: 7,
    /** Densify track segments so no hex between two fixes is skipped (km). */
    sampleSpacingKm: 0.2,
  },

  upload: {
    maxFileBytes: 20 * 1024 * 1024,
    minPoints: 10,
  },

  validation: {
    /** Fixes implying more than this ground speed are treated as GPS errors. */
    maxPlausibleSpeedKt: 700,
    /** Sustained ground speed above this looks like a jet airliner: above the fastest class plus a strong tailwind. */
    airlinerSpeedKt: 420,
    /** How long the airliner speed must be held before rejecting (s). */
    airlinerSustainSec: 600,
    /** Reject the file if more than this share of fixes are impossible jumps. */
    maxBadPointShare: 0.05,
    /** Gaps longer than this split the track; no hexes are filled across. */
    maxGapSec: 180,
    /** Ground speed that separates taxiing from flying. */
    minAirborneSpeedKt: 35,
    /** An airborne segment must hold minAirborneSpeedKt for this long (s). */
    minAirborneSec: 180,
    /**
     * A dip below flying speed shorter than this, between two fast stretches,
     * is a tight turn or a GPS blip, not a stop: nobody lands, stops and takes
     * off again in this time (s).
     */
    minStopSec: 30,
    /** And climb at least this far above the departure altitude (ft). */
    minClimbFt: 300,
    /** Allowed clock skew for "timestamps in the future" (s). */
    futureToleranceSec: 3600,
  },

  /**
   * Recording flights in the background on the phone (native app only, opt-in
   * in Settings). The phone only decides what to upload; the server still
   * scores and checks every flight exactly like a file the pilot picked.
   */
  autoRecord: {
    /** Ground speed that starts a recording: the take-off roll (kt). */
    startSpeedKt: 35,
    /** Fixes kept from before the start, so the recording begins on the ground (s). */
    preRollSec: 300,
    /** A recording ends after this long below startSpeedKt without climbing or descending (s). */
    endGroundSec: 300,
    /** "Without climbing or descending": the altitude stays within this band (ft). */
    endGroundBandFt: 150,
    /** No fix for this long (phone off, app stopped) ends the recording at its last fix (s). */
    endGapSec: 900,
    /** A recording never runs longer than this (h). */
    maxHours: 16,
    /** To be kept, it must climb this far above where it started (ft)... */
    earlyClimbFt: 800,
    /** ...within this long of first reaching startSpeedKt, which a drive up a mountain road doesn't (s). */
    earlyClimbSec: 600,
  },

  holds: {
    /**
     * A held flight (looks computer-made) is cleared when the pilot gave a
     * registration and the flight passes the ADS-B check. ADS-B verifies the
     * pilot's own upload here; it never adds territory by itself.
     */
    clearOnAdsbPass: true as boolean,
  },

  fabrication: {
    /** Coefficient of variation of airborne speed below this is suspicious. */
    minSpeedVariation: 0.01,
  },

  adsb: {
    /** Upload and ADS-B fixes are paired if within this many seconds. */
    pairWindowSec: 30,
    /** A paired fix "matches" if the positions are within this distance (km). */
    matchKm: 1.0,
    /** Share of the upload's airborne minutes that ADS-B must cover to judge at all. */
    minCoverageShare: 0.1,
    /** Coverage needed for a pass (low because ADS-B coverage near the ground is patchy). */
    passCoverageShare: 0.3,
    /** Share of paired fixes that must match for a pass. */
    passMatchShare: 0.9,
    /** Lookups per flight before a failing provider (bad token, no credits, outage) stops being retried. */
    maxAttempts: 6,
    /** A flight whose ADS-B track doesn't match is deleted, leaving only the reason (Morgan, 17 Dec). */
    deleteOnFail: true,
  },

  airports: {
    /** A full-stop landing or a departure within this distance of an airport is a visit (NM). */
    visitRadiusNm: 2,
    /** OurAirports types we import. Heliports, balloonports and closed fields are left out. */
    types: ['large_airport', 'medium_airport', 'small_airport', 'seaplane_base'] as readonly string[],
    countries: ['CA', 'US'] as readonly string[],
    /**
     * Ground-travel check against airport elevation: within this many seconds
     * of leaving the ground at a known airport, the track must be at least
     * `climbAboveFieldFt` above that airport's published elevation (about
     * 170 ft/min, well below any aeroplane's climb), and likewise in the
     * seconds before touching down. A drive up a mountain road is far slower.
     */
    climbWindowSec: 180,
    climbAboveFieldFt: 500,
  },

  /**
   * Ranked map (Morgan, Dec 2026): resets monthly; the last pilot to fly over
   * a hex owns it. Order is by when the hex was flown, never by upload time.
   */
  ranked: {
    /**
     * Boards and region crowns are won by how long you held hexes (hex-days),
     * not by what you hold at month end, so there's no rush at the end.
     * true = a hex can change hands at most once per Zulu day (off: Morgan's
     * plain last-touch rule).
     */
    changeHandsOncePerDay: false as boolean,
  },

  /**
   * Club map: each pilot from the holding club who flies a hex (once per day)
   * adds 1 armor, up to maxArmor; each pilot from a rival club removes 1. When
   * it would reach 0 the hex goes straight to the rival club at 1 armor. Club
   * pilots sharing one aircraft count once. Resets monthly.
   */
  clubs: {
    maxArmor: 5,
    maxMembers: 30,
    /** Joining counts from the next Monday 00:00Z, so nobody hops to the winning club mid-week. */
    joinEffectiveNextWeek: true,
  },

  scoring: {
    /** One scoring event per pilot per hex per day, worth the aircraft class weight. */
    pointsPerHexPerDay: 1,
    maxCrewPerFlight: 2,
    /** Equal totals: whoever reached that total first keeps the hex. */
    tieRule: 'first-to-reach' as const,
    /**
     * Days and seasons are Zulu (UTC) dates taken from the track's own GPS
     * timestamps, so no phone or account setting can move them.
     */
    timeZone: 'UTC',
    /** Flights uploaded later than this after the month ends count for the personal map only. */
    lateUploadGraceDays: 3,
    /**
     * Only flights ADS-B confirmed count for ranked, club and boards (Morgan, 17 Dec);
     * the rest stay on the personal map. Applies while a provider is configured.
     */
    requireAdsbPass: true,
    /**
     * Fatigue taper (principle 1). Full points for hexes (and distance) flown
     * while the pilot has under `fullPointsAirborneHours` of airborne time from
     * flights that landed in the previous `taperWindowHours` (counted from each
     * landing, so a flight stays on the clock until 12 hours after it landed;
     * no midnight reset to game), then a straight-line drop to zero at
     * `zeroPointsAirborneHours`.
     * Flying past that still fills the personal map; it just earns no
     * competitive points.
     */
    fullPointsAirborneHours: 4,
    zeroPointsAirborneHours: 5,
    taperWindowHours: 12,
  },

  /**
   * Aircraft classes. Faster aircraft cross more hexes per hour, so each hex is
   * worth less: points per hex = weight. A class is never lower than the speed
   * the track actually shows (see inferClass), so claiming "trainer" in a
   * turboprop doesn't work.
   */
  aircraftClasses: {
    // Boundaries are published maximum cruise true airspeeds (KTAS):
    //   trainer: C172S 124, Archer ~128, DA40 NG 154          -> up to 160
    //   high-performance: Bonanza G36 174, SR22 183, SR22T 213,
    //     Mooney Acclaim Ultra 242                            -> up to 250
    //   turboprop: PC-12 NGX 290, TBM 960 330                 -> up to 340
    trainer: { label: 'Trainer and light piston', weight: 1, maxCruiseKtas: 160 },
    high_performance: { label: 'High-performance piston', weight: 0.5, maxCruiseKtas: 250 },
    turboprop: { label: 'Turboprop', weight: 0.25, maxCruiseKtas: 340 },
  },
  /**
   * A track only shows ground speed, which includes wind. A flight moves up a
   * class when its sustained ground speed beats the class's top cruise speed
   * by more than this (a strong tailwind at cruise altitude), so a tailwind
   * alone never bumps an honest pilot.
   */
  classWindAllowanceKt: 40,
  /**
   * Single-engine piston models whose published max cruise is above the
   * trainer limit, for when a register lists no speed (the Canadian register
   * never does). Model names are matched case-insensitively from the start.
   * Only models with a checked published speed go here.
   */
  modelClasses: [
    { model: '^SR22', class: 'high_performance', note: 'Cirrus SR22 183 KTAS, SR22T 213 KTAS (cirrusaircraft.com)' },
    { model: '^G36$', class: 'high_performance', note: 'Beechcraft Bonanza G36 174 KTAS (AeroCorner list)' },
  ] as readonly { model: string; class: 'trainer' | 'high_performance' | 'turboprop'; note: string }[],
  /** Ground speed must be held this long to move a flight up a class (s). */
  classSustainSec: 300,

  /**
   * Regions: the Calgary area split into named sectors whose hexes are
   * crowned weekly and monthly. Every hex in a ring around CYYC belongs to the
   * nearest sector seed, so the sectors meet along hex edges (the lines drawn
   * on the map). The middle of the ring (the city and the CYYC control zone)
   * belongs to no region, so nothing rewards flying there. Seeds and radii
   * are first guesses for local pilots to adjust; not official airspace.
   * Ids are kept stable (old crowns refer to them).
   */
  regions: {
    /**
     * Separate named areas across Alberta (generated at the Calgary density
     * by scripts/make-regions.ts) and within 300 NM of Springbank (CYBW) in
     * the neighbouring provinces and states, each a disc of
     * hexes around its centre. They don't tile the map: the space between them
     * belongs to nobody, so busy routes and the airspace around the big
     * airports never become a reason to crowd in. Where two discs would touch,
     * a hex goes to the nearer centre. Each is named after one place on the VFR
     * charts (a town or landmark, never two names joined); ids kept from
     * earlier versions.
     */
    areas: [...CALGARY_AREAS, ...ALBERTA_AREAS, ...NEIGHBOUR_AREAS, ...WEST_AREAS, ...CANADA_AREAS, ...US_AREAS] as readonly Area[],
    /** Regions stay within this distance of the home airport (NM). */
    reach: { lat: 51.103982, lon: -114.369378, nm: 300 },
    /**
     * Never in any region: busy airspace where a game shouldn't add traffic
     * (towered or airline airports, cities, military fields). Circles (centre
     * and radius in km); local pilots can add more.
     */
    keepOut: [...BASE_KEEP_OUT, ...CANADA_KEEP_OUT, ...US_KEEP_OUT] as readonly { name: string; lat: number; lon: number; km: number }[],
    /** Bonus points on the crowns board for 1st, 2nd and 3rd in each region each week (Monday 00:00Z start). */
    weeklyBonus: [3, 2, 1] as readonly number[],
    /**
     * Airports are regions too, crowned by distinct Zulu days with a landing
     * (never by circuits flown). A weekly crown earns the bonus only if at
     * least this many pilots competed in that region or airport that week, so
     * nobody farms empty strips or quiet corners.
     */
    minContenders: 2,
  },
} as const;

export type GameConfig = typeof gameConfig;
