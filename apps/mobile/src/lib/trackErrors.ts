/**
 * Why a flight wasn't scored, in the pilot's language. The worker stores the
 * English message from core's `TrackError` (and the code); fixed messages are
 * looked up as they are, and the few with numbers in them are rebuilt here.
 * Keep in step with packages/core/src/parse and validate.ts and the server's
 * process-flight.ts (the i18n test checks these are translated).
 */
import { N_, t, tMaybe } from './i18n';

/** Fixed messages, marked so the i18n test makes sure each has a translation. */
export const FIXED_TRACK_ERRORS = [
  N_('The track has times in the future. Check the device clock and export again.'),
  N_('The track has no altitude, so we can’t tell a flight from a drive. Export a track log that includes altitude.'),
  N_('This looks like ground travel, not a flight: it never climbed well above the ground at flying speed. If it was a flight, start recording before take-off and stop after landing.'),
  N_('This looks like ground travel, not a flight: it left and arrived at airports without climbing or descending like an aircraft. If it was a flight, start recording before take-off and stop after landing.'),
  N_('This looks like an airline flight: it held airliner speeds for a long time. If you fly a fast turbine aircraft, contact us.'),
  N_('The file is empty.'),
  N_('This file is compressed (a KMZ or ZIP). Export the flight as GPX or KML instead, or unzip it first.'),
  N_('IGC files from gliding loggers aren’t supported yet. Export the flight as GPX or KML.'),
  N_('CSV track logs aren’t supported yet. Export the same flight as GPX or KML.'),
  N_('This isn’t a GPX or KML file. Export your flight as GPX or KML and try again.'),
  N_('The file is damaged or incomplete. Try exporting it again.'),
  N_('This file has a planned route or waypoints, not a recorded flight. Export the track log instead.'),
  N_('No flight track was found in this file.'),
  N_('The track has no times, so we can’t tell when or how fast it was flown. Export the recorded track log, not a route.'),
  N_('This KML has a line but no times, so we can’t tell when or how fast it was flown. Export the full track log.'),
  N_('This flight is already on your account (uploaded by you, or you joined it as crew), so it counts once.'),
];

export function trackErrorText(code: string | null | undefined, message: string): string {
  const nums = message.match(/\d+(\.\d+)?/g) ?? [];
  switch (code) {
    case 'TOO_FEW_POINTS':
      return t('The track has only {n} usable points. It needs at least {min}.', { n: nums[0], min: nums[1] });
    case 'TOO_MANY_BAD_POINTS':
      return t('{n}% of the points jump impossibly far. The GPS signal was too poor to score this flight.', { n: nums[0] });
    case 'FILE_TOO_LARGE':
      return t('The file is over {n} MB.', { n: nums[0] });
    default:
      return tMaybe(message);
  }
}

/**
 * An ADS-B check's reason (written in English by core's adsb.ts and the
 * server's process-flight.ts), in the pilot's language. Keep the patterns in
 * step with those files; anything else is shown as it came.
 */
export function adsbReasonText(reason: string | null | undefined): string {
  if (!reason) return '';
  let m: RegExpMatchArray | null;
  if ((m = reason.match(/^ADS-B saw this aircraft for only (\S+) of the flight, too little to check\.$/))) return t('ADS-B saw this aircraft for only {share} of the flight, too little to check.', { share: m[1] });
  if ((m = reason.match(/^The aircraft's ADS-B track doesn't match this upload \((\S+) of positions agree\)\.$/))) return t('The aircraft\'s ADS-B track doesn\'t match this upload ({share} of positions agree).', { share: m[1] });
  if ((m = reason.match(/^ADS-B agrees where it saw the aircraft, but covered only (\S+) of the flight\.$/))) return t('ADS-B agrees where it saw the aircraft, but covered only {share} of the flight.', { share: m[1] });
  if ((m = reason.match(/^ADS-B confirms this aircraft flew this route \((\S+) of (\S+) coverage agree\)\.$/))) return t('ADS-B confirms this aircraft flew this route ({match} of {coverage} coverage agree).', { match: m[1], coverage: m[2] });
  if ((m = reason.match(/^ADS-B history goes back (\d+) days, so this older flight can't be checked\.$/))) return t('ADS-B history goes back {n} days, so this older flight can\'t be checked.', { n: m[1] });
  if (reason === 'The ADS-B check could not be completed. We will try again later.') return t('The ADS-B check could not be completed. We will try again later.');
  if (reason === 'The ADS-B check could not be completed.') return t('The ADS-B check could not be completed.');
  return tMaybe(reason);
}
