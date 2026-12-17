export { gameConfig, type GameConfig } from './config.ts';
export * from './types.ts';
export { parseTrackFile, trackContentType } from './parse/index.ts';
export { validateTrack, isSuspicious } from './validate.ts';
export { trackToCells, cellsToGeoJSON, cellsInBox, gridEdges, type CellCrossing } from './hex.ts';
export { fileHash, trackFingerprint, sameFlightScore } from './dedupe.ts';
export { distanceKm, speedKt } from './geo.ts';
export { compareWithAdsb, type AdsbProvider, type AdsbComparison, type AdsbResult } from './adsb.ts';

import { parseTrackFile } from './parse/index.ts';
import { validateTrack, type ValidateOptions } from './validate.ts';
import { trackToCells } from './hex.ts';

/** File in, hexes out: the whole milestone 1 pipeline. */
export function processTrackFile(input: string | Uint8Array, opts?: ValidateOptions) {
  const parsed = parseTrackFile(input);
  const track = validateTrack(parsed, opts);
  const cells = trackToCells(track);
  return { parsed, track, cells };
}
export { inferClass, classWeight, scoringDay, seasonKey, seasonStatus, sustainedCruiseKt, airborneSecondsBefore, fatigueMultiplier, airborneDistanceProfile, distancePoints, AIRCRAFT_CLASSES, type AircraftClass } from './scoring.ts';
export { parseCsv, parseCsvObjects } from './csv.ts';
export { parseRunways, runwaysGeoJSON, packRunways, unpackRunways, runwaysInBox, runwaySurface, identHeading, inMapCoverage, type Runway, type RunwaySurface } from './runways.ts';
export { parseOurAirports, groundStops, nearestAirport, airportClimbCheck, type Airport, type GroundStop } from './airports.ts';
export { normalizeRegistration, classFromRegister, parseFaaAcftRef, parseFaaMaster, parseCcar, type RegistryAircraft, type FaaRef } from './registry.ts';
export { regionCells, regionOutline, regionBounds, regionOfCell, regionsInBox, nearAnyRegion, weekStart, type Region } from './regions.ts';
export { planReveal, revealFrame, ROUTE_SHARE, type RevealInput, type RevealPlan, type RevealFrame, type RevealCell, type RevealAirport } from './reveal.ts';
export { planMapReplay, mapReplayFrame, type MapReplayInput, type MapReplayPlan, type MapReplayFrame, type ReplayLeg, type ReplayPlane } from './map-replay.ts';
export { rankedReplay, clubReplay, type Touch, type RankedChange, type ClubCell } from './territory.ts';
export * from './chat.ts';
export * from './emblem.ts';
export * from './milestones.ts';
export * from './rewards.ts';
export * from './shop.ts';
export * from './sun.ts';
export * from './pilot-names.ts';
export * from './format.ts';
export { newRecorder, recorderStep, recorderIdleCheck, keepRecording, recordingToGpx, type RecorderState, type RecorderEvent, type KeepVerdict } from './recorder.ts';
