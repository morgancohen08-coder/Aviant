/**
 * Every tunable game value lives here. Scored flights record CONFIG_VERSION,
 * so a month can be re-scored fairly after a change.
 *
 * Safety rule: none of these values may reward speed, altitude, low flying,
 * long duty days or flying in a short time window. Speed and altitude are
 * used only to reject tracks that cannot be a GA flight.
 */
export const gameConfig = {
  version: '2026-12-12.2',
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
    /** Sustained ground speed above this looks like an airliner (above the fastest class). */
    airlinerSpeedKt: 380,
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
    /** And climb at least this far above the departure altitude (ft). */
    minClimbFt: 300,
    /** Allowed clock skew for "timestamps in the future" (s). */
    futureToleranceSec: 3600,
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
    visitRadiusNm: 2,
  },

  scoring: {
    /** One scoring event per pilot per hex per day, worth the aircraft class weight. */
    pointsPerHexPerDay: 1,
    maxCrewPerFlight: 2,
    /** Equal totals: whoever reached that total first keeps the hex. */
    tieRule: 'first-to-reach' as const,
    /** Season = calendar month in this time zone; days are counted in it too. */
    timeZone: 'America/Edmonton',
    /** Flights uploaded later than this after the month ends count for the personal map only. */
    lateUploadGraceDays: 3,
    /** Points never count from flights whose ADS-B check failed. Require a pass as well? */
    requireAdsbPass: false,
    /**
     * Fatigue taper (principle 1). Full points for hexes (and distance) flown
     * within a pilot's first `fullPointsAirborneHours` of airborne time in a
     * day, then a straight-line drop to zero at `zeroPointsAirborneHours`.
     * Flying past that still fills the personal map; it just earns no
     * competitive points.
     */
    fullPointsAirborneHours: 4,
    zeroPointsAirborneHours: 5,
  },

  /**
   * Aircraft classes. Faster aircraft cross more hexes per hour, so each hex is
   * worth less: points per hex = weight. A class is never lower than the speed
   * the track actually shows (see inferClass), so claiming "trainer" in a
   * turboprop doesn't work.
   */
  aircraftClasses: {
    // maxCruiseKt is ground speed held for 5 minutes, with room for a strong tailwind.
    trainer: { label: 'Trainer and light piston', weight: 1, maxCruiseKt: 160 },
    high_performance: { label: 'High-performance piston', weight: 0.5, maxCruiseKt: 240 },
    turboprop: { label: 'Turboprop', weight: 0.25, maxCruiseKt: 360 },
  },
  /** Ground speed must be held this long to move a flight up a class (s). */
  classSustainSec: 300,
} as const;

export type GameConfig = typeof gameConfig;
