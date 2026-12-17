/**
 * Why a flight is held (status 'flagged'), in words for pilots. A held flight
 * is on the pilot's personal map and airport collection, but not on the
 * ranked or club maps or the boards (anti-cheat: it looks computer-made).
 */
import { t } from './i18n';

export function heldWhy(flags: string[] | null | undefined): string {
  const f = flags ?? [];
  const speed = f.includes('CONSTANT_SPEED'), wobble = f.includes('NO_GPS_NOISE');
  if (speed && wobble) return t('The track looks computer-made (the speed never changes and the line has none of the small wobble real GPS has).');
  if (speed) return t('The track looks computer-made (the speed never changes).');
  if (wobble) return t('The track looks computer-made (the line has none of the small wobble real GPS has).');
  return t('The track looks computer-made.');
}

export function heldReason(flags: string[] | null | undefined): string {
  return `${heldWhy(flags)} $It's on your personal map and airports, but not on the ranked or club maps or the boards until a reviewer or the ADS-B check (when you gave a registration) confirms it. Tracks recorded in flight usually vary enough not to trip this.`;
}
