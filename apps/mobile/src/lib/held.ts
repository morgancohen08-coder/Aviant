/**
 * Why a flight is held (status 'flagged'), in words for pilots. A held flight
 * is on the pilot's personal map and airport collection, but not on the
 * ranked or club maps or the boards (anti-cheat: it looks computer-made).
 */
export function heldReason(flags: string[] | null | undefined): string {
  const f = flags ?? [];
  const why = [
    f.includes('CONSTANT_SPEED') ? 'the speed never changes' : '',
    f.includes('NO_GPS_NOISE') ? 'the line has none of the small wobble real GPS has' : '',
  ].filter(Boolean).join(' and ');
  return `This track looks computer-made${why ? ` (${why})` : ''}. It's on your personal map and airports, but not on the ranked or club maps or the boards. Tracks recorded in flight usually vary enough not to trip this.`;
}
