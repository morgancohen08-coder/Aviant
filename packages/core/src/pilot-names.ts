/**
 * Random display names for new pilots who don't want to pick one:
 * an aviation-flavoured adjective, an aviation noun and four digits,
 * e.g. "SteadyAileron7283" (Morgan). Words are plain and friendly so the
 * blocked-terms filter never trips; names always fit the 2–40 character rule.
 */

export const NAME_ADJECTIVES = [
  'Adventurous', 'Airborne', 'Aloft', 'Bold', 'Breezy', 'Bright', 'Calm', 'Cloudy', 'Coastal', 'Curious',
  'Daring', 'Dawn', 'Easy', 'Gliding', 'Golden', 'Grassy', 'Happy', 'High', 'Lofty', 'Lucky',
  'Mellow', 'Misty', 'Nimble', 'Northern', 'Patient', 'Prairie', 'Quiet', 'Rocky', 'Rolling', 'Rustic',
  'Silver', 'Sky', 'Smooth', 'Soaring', 'Sunny', 'Steady', 'Swift', 'Trusty', 'Wandering', 'Western',
] as const;

export const NAME_NOUNS = [
  'Aileron', 'Airfoil', 'Altimeter', 'Approach', 'Beacon', 'Biplane', 'Canard', 'Ceiling', 'Chock', 'Circuit',
  'Compass', 'Contrail', 'Cowling', 'Crosswind', 'Elevator', 'Flaps', 'Floatplane', 'Glider', 'Hangar', 'Headwind',
  'Horizon', 'Logbook', 'Navigator', 'Propeller', 'Rudder', 'Runway', 'Seaplane', 'Slipstream', 'Spinner', 'Tailwheel',
  'Taildragger', 'Tailwind', 'Taxiway', 'Thermal', 'Throttle', 'Trim', 'Updraft', 'Waypoint', 'Windsock', 'Wingtip',
] as const;

/** `rand` returns [0, 1), like Math.random; pass a seeded one in tests. */
export function randomPilotName(rand: () => number = Math.random): string {
  const pick = <T>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(rand() * list.length))]!;
  const digits = String(Math.min(9999, Math.floor(rand() * 10000))).padStart(4, '0');
  return `${pick(NAME_ADJECTIVES)}${pick(NAME_NOUNS)}${digits}`;
}
