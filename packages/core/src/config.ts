/**
 * Every tunable game value lives here. Scored flights record CONFIG_VERSION,
 * so a month can be re-scored fairly after a change.
 *
 * Safety rule: none of these values may reward speed, altitude, low flying,
 * long duty days or flying in a short time window. Speed and altitude are
 * used only to reject tracks that cannot be a GA flight.
 */
export const gameConfig = {
  version: '2026-12-12.1',
  appName: 'Airspace', // placeholder name, change here only

  hex: {
    /** H3 resolution for both maps. Res 7 is about 5.2 km² per hex. */
    resolution: 7,
    /** Densify track segments so no hex between two fixes is skipped (km). */
    sampleSpacingKm: 0.4,
  },

  upload: {
    maxFileBytes: 20 * 1024 * 1024,
    minPoints: 10,
  },

  validation: {
    /** Fixes implying more than this ground speed are treated as GPS errors. */
    maxPlausibleSpeedKt: 700,
    /** Sustained ground speed above this looks like an airliner. */
    airlinerSpeedKt: 300,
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
    pointsPerHexPerDay: 1,
    dailyHexCap: 150,
    maxCrewPerFlight: 2,
    tieRule: 'first-to-reach' as const,
  },
} as const;

export type GameConfig = typeof gameConfig;
