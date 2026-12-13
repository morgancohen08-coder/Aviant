export interface TrackPoint {
  lat: number;
  lon: number;
  /** Altitude in metres (GPS/MSL as recorded), or null if the file had none. */
  altM: number | null;
  /** Unix time in milliseconds. */
  t: number;
}

export type TrackFormat = 'gpx' | 'kml';

export interface ParsedTrack {
  format: TrackFormat;
  name: string | null;
  /** Points in file order, possibly from several segments. */
  points: TrackPoint[];
}

/** Stable codes so the app can show a specific, pilot-friendly message. */
export type TrackErrorCode =
  | 'FILE_EMPTY'
  | 'FILE_TOO_LARGE'
  | 'UNKNOWN_FORMAT'
  | 'ZIPPED_FILE'
  | 'UNSUPPORTED_FORMAT'
  | 'MALFORMED_XML'
  | 'NO_TRACK'
  | 'ROUTE_NOT_TRACK'
  | 'NO_TIMESTAMPS'
  | 'TOO_FEW_POINTS'
  | 'TIMES_IN_FUTURE'
  | 'TOO_MANY_BAD_POINTS'
  | 'NO_ALTITUDE'
  | 'GROUND_TRAVEL'
  | 'AIRLINER';

export class TrackError extends Error {
  constructor(
    public readonly code: TrackErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'TrackError';
  }
}

export type TrackFlag = 'CONSTANT_SPEED' | 'NO_GPS_NOISE' | 'WEAK_CLIMB';

export interface Segment {
  points: TrackPoint[];
  airborne: boolean;
}

export interface ValidatedTrack {
  /** Cleaned points (bad fixes removed), sorted by time. */
  points: TrackPoint[];
  /** Split at gaps and classified as ground or airborne. */
  segments: Segment[];
  droppedPoints: number;
  flags: TrackFlag[];
  startTime: number;
  endTime: number;
  stats: {
    airborneSec: number;
    airborneDistanceKm: number;
    maxGroundSpeedKt: number;
  };
}
