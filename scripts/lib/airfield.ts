/** Pieces of simulated flights around an airfield: taxi and take-off, circuits, landing. */
import { hold, type Leg } from './simulate.ts';

/** Offset a position by km north and east. */
export const off = (p: { lat: number; lon: number }, northKm: number, eastKm: number) => ({
  lat: p.lat + northKm / 111.32,
  lon: p.lon + eastKm / (111.32 * Math.cos((p.lat * Math.PI) / 180)),
});

/** Taxi out, run-up, and a take-off roll heading east from an airport. */
export function departure(apt: { lat: number; lon: number; elevFt: number }): { start: { lat: number; lon: number; altFt: number }; legs: Leg[] } {
  const apron = off(apt, 0.35, -0.2);
  const hold1 = off(apt, 0, -1.0);
  return {
    start: { ...apron, altFt: apt.elevFt },
    legs: [
      { to: hold1, altFt: apt.elevFt, speedKt: 12 },
      hold(hold1, apt.elevFt, 150),
      { to: off(apt, 0, -0.2), altFt: apt.elevFt, speedKt: 45 }, // roll
      { to: off(apt, 0.05, 1.2), altFt: apt.elevFt + 400, speedKt: 70 }, // lift-off and initial climb
    ],
  };
}

/** One left-hand circuit at 1,000 ft above the airport, ending on short final. */
export function circuit(apt: { lat: number; lon: number; elevFt: number }): Leg[] {
  const tpa = apt.elevFt + 1000;
  return [
    { to: off(apt, 0.1, 3.0), altFt: apt.elevFt + 700, speedKt: 75 },
    { to: off(apt, 2.2, 3.0), altFt: tpa, speedKt: 80 }, // crosswind
    { to: off(apt, 2.2, -4.5), altFt: tpa, speedKt: 95 }, // downwind
    { to: off(apt, 0, -4.5), altFt: apt.elevFt + 600, speedKt: 80 }, // base
    { to: off(apt, 0, -1.0), altFt: apt.elevFt + 50, speedKt: 70 }, // final
    { to: off(apt, 0, 0.0), altFt: apt.elevFt, speedKt: 60 }, // touchdown
    { to: off(apt, 0.05, 1.2), altFt: apt.elevFt + 400, speedKt: 70 }, // touch and go
  ];
}

export function landing(apt: { lat: number; lon: number; elevFt: number }): Leg[] {
  const tpa = apt.elevFt + 1000;
  return [
    { to: off(apt, 2.2, -4.5), altFt: tpa, speedKt: 95 },
    { to: off(apt, 0, -4.5), altFt: apt.elevFt + 600, speedKt: 80 },
    { to: off(apt, 0, -1.0), altFt: apt.elevFt + 50, speedKt: 70 },
    { to: off(apt, 0, 0.3), altFt: apt.elevFt, speedKt: 55 },
    { to: off(apt, 0, 0.9), altFt: apt.elevFt, speedKt: 25 },
    { to: off(apt, 0.35, 0.6), altFt: apt.elevFt, speedKt: 10 },
  ];
}

