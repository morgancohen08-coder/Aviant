/**
 * Game words that come from core (milestones, titles, rewards, aircraft
 * classes, shop items, stickers) in the pilot's language. Core keeps the
 * English; the i18n test checks every name core can produce is translated.
 */
import type { Milestone } from '@airspace/core';
import { t, tMaybe, tn } from './i18n';

/** A milestone's goal, rebuilt from its family and count (core writes it in English). */
export function milestoneGoal(m: Milestone): string {
  const n = Number(m.id.split('-').pop()) || 1;
  switch (m.family) {
    case 'Explorer': return tn(n, 'Fly over {n} different hex', 'Fly over {n} different hexes');
    case 'Stamps': return tn(n, 'Land or depart at {n} different airport', 'Land or depart at {n} different airports');
    case 'Seasons': return tn(n, 'Fly in {n} different month (any months, no streak needed)', 'Fly in {n} different months (any months, no streak needed)');
    case 'Logbook': return tn(n, 'Upload {n} flight', 'Upload {n} flights');
    case 'Rival': return tn(n, 'Take over {n} hex on the ranked map', 'Take over {n} hexes on the ranked map');
    case 'Regions': return n === 1 ? t('Fly through one of the named regions') : t('Fly through {n} of the named regions', { n });
    case 'Crew': return tn(n, 'Join {n} shared flight as crew', 'Join {n} shared flights as crew');
    case 'Club': return t('Start or join a club');
    default: return tMaybe(m.goal);
  }
}

/** The same milestone with its title and goal translated, for showing. */
export const localMilestone = (m: Milestone): Milestone => ({ ...m, title: tMaybe(m.title), goal: milestoneGoal(m) });

/** Titles, banner designs and colours, shop items, stickers, aircraft classes: names from core. */
export const gameName = (english: string | null | undefined): string => tMaybe(english);
