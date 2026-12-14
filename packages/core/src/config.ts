/**
 * Every tunable game value lives here. Scored flights record CONFIG_VERSION,
 * so a month can be re-scored fairly after a change.
 *
 * Safety rule: none of these values may reward speed, altitude, low flying,
 * long duty days or flying in a short time window. Speed and altitude are
 * used only to reject tracks that cannot be a GA flight.
 */
import { ALBERTA_AREAS } from './regions-alberta.ts';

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

export const gameConfig = {
  version: '2026-12-14.2',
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
    /** Points never count from flights whose ADS-B check failed. Require a pass as well? */
    requireAdsbPass: false,
    /**
     * Fatigue taper (principle 1). Full points for hexes (and distance) flown
     * while the pilot has under `fullPointsAirborneHours` of airborne time in
     * the previous `taperWindowHours` (a rolling window, so there is no
     * midnight reset to game), then a straight-line drop to zero at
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
    areas: [...CALGARY_AREAS, ...ALBERTA_AREAS, ...NEIGHBOUR_AREAS] as readonly Area[],
    /** Regions stay within this distance of the home airport (NM). */
    reach: { lat: 51.103982, lon: -114.369378, nm: 300 },
    /**
     * Never in any region: busy airspace where a game shouldn't add traffic
     * (towered or airline airports, cities, military fields). Circles (centre
     * and radius in km); local pilots can add more.
     */
    keepOut: [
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
      { name: 'Kalispell (KGPI)', lat: 48.3105, lon: -114.256, km: 10 },
      { name: 'Great Falls (KGTF), Malmstrom and the city', lat: 47.5, lon: -111.3, km: 20 },
      { name: 'Missoula (KMSO)', lat: 46.9158, lon: -114.091, km: 10 },
      { name: 'Helena (KHLN)', lat: 46.6068, lon: -111.983, km: 10 },
      { name: 'Spokane and its airports', lat: 47.66, lon: -117.43, km: 25 },
    ] as readonly { name: string; lat: number; lon: number; km: number }[],
    /** Bonus points on the crowns board for 1st, 2nd and 3rd in each region each week (Monday 00:00Z start). */
    weeklyBonus: [3, 2, 1] as readonly number[],
    /**
     * Airports are regions too, crowned by distinct Zulu days with a landing
     * (never by circuits flown). A weekly crown earns the bonus only if at
     * least this many pilots competed in that region or airport that week, so
     * nobody farms empty strips or quiet corners.
     */
    minContenders: 2,
    /** Titles for 1st, 2nd and 3rd; each pilot picks a form. */
    titles: {
      king: ['King', 'Prince', 'Duke'],
      queen: ['Queen', 'Princess', 'Duchess'],
      neutral: ['Monarch', 'Heir', 'Noble'],
    },
  },
} as const;

export type GameConfig = typeof gameConfig;
