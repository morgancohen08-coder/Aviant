/** The taper's 12-hour window runs from each landing (no database needed). */
import { describe, expect, it } from 'vitest';
import { priorAirborneSec } from '../src/competitive.ts';

const at = (iso: string) => new Date(iso);
const H = 3600;

// A five-hour flight: off at 08:00Z, landed at 13:00Z, 4.8 h airborne.
const earlier = { started_at: at('2026-12-10T08:00:00Z'), ended_at: at('2026-12-10T13:00:00Z'), airborne_sec: 4.8 * H };

describe('taper window', () => {
  it('keeps a whole flight on the clock until 12 hours after it landed', () => {
    // 8 h after landing: all 4.8 h still count (a window from take-off would have dropped the first hour).
    expect(priorAirborneSec({ started_at: at('2026-12-10T21:00:00Z') }, [earlier])).toBe(4.8 * H);
    // A minute before the 12 hours are up: still all of it.
    expect(priorAirborneSec({ started_at: at('2026-12-11T00:59:00Z') }, [earlier])).toBe(4.8 * H);
  });

  it('drops a flight at once 12 hours after its landing', () => {
    expect(priorAirborneSec({ started_at: at('2026-12-11T01:00:00Z') }, [earlier])).toBe(0);
    expect(priorAirborneSec({ started_at: at('2026-12-11T09:00:00Z') }, [earlier])).toBe(0);
  });

  it('adds up every flight that landed in the window and ignores later ones', () => {
    const second = { started_at: at('2026-12-10T15:00:00Z'), ended_at: at('2026-12-10T16:00:00Z'), airborne_sec: 0.9 * H };
    const later = { started_at: at('2026-12-10T23:00:00Z'), ended_at: at('2026-12-10T23:30:00Z'), airborne_sec: 0.4 * H };
    expect(priorAirborneSec({ started_at: at('2026-12-10T20:00:00Z') }, [earlier, second, later])).toBeCloseTo(5.7 * H);
    // At 02:00Z the first flight has dropped off; the second (landed 16:00Z) still counts.
    expect(priorAirborneSec({ started_at: at('2026-12-11T02:00:00Z') }, [earlier, second])).toBeCloseTo(0.9 * H);
  });
});
