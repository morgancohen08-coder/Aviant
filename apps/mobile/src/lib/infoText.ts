/**
 * The Info page's words (Morgan and Claude drafted them together). Kept here
 * as plain data so the text can change without touching the layout. Keep it in
 * step with the real rules in packages/core/src/config.ts and CLAUDE.md.
 */
import type { IconName } from '../components/ui';
import { N_ } from './i18n';

export interface InfoSection { title: string; icon: IconName; paragraphs?: string[]; bullets?: string[] }

export const INFO_SECTIONS: InfoSection[] = [
  {
    title: N_('Beta'), icon: 'flask',
    paragraphs: [
      N_('When the beta ends, all data is wiped so everyone starts even at launch: flights, maps, scores, posts, messages, coins and items. Every pilot who joined during the beta keeps a Beta tester tag.'),
    ],
  },
  {
    title: N_('How Aviant works'), icon: 'airplane',
    paragraphs: [
      N_('Fly with your phone or ForeFlight recording, then upload the track (GPX or KML) after you land. Aviant turns where you flew into hexes on the map.'),
      N_('Start recording before takeoff and stop after landing.'),
    ],
  },
  {
    title: N_('Your map'), icon: 'map',
    paragraphs: [
      N_('Every hex you fly over stays on your personal map for good. Land at an airport and it goes in your passport. Touch-and-goes and low passes don\'t count, only a full stop.'),
    ],
  },
  {
    title: N_('Ranked map'), icon: 'trophy',
    paragraphs: [
      N_('The last pilot to fly over a hex holds it. You score hex-days, one for each day you hold a hex, and the map resets each month (Zulu time). Region crowns go to whoever holds the most hex-days in a named region that week.'),
    ],
  },
  {
    title: N_('Clubs'), icon: 'shield',
    paragraphs: [
      N_('Club members build up armor on a hex (up to 5) and rival pilots wear it down. Anyone can start a club and share a code.'),
    ],
  },
  {
    title: N_('Fair for everyone'), icon: 'people',
    paragraphs: [
      N_('Faster aircraft earn less distance per mile, so a trainer isn\'t outpaced by a turboprop. Leaderboards count days flown, not hours. Nothing you can buy affects standings; the shop is cosmetic only.'),
    ],
  },
  {
    title: N_('Flying safely comes first'), icon: 'shield-checkmark',
    bullets: [
      N_('Nothing to do in the cockpit, and you upload once you\'re on the ground.'),
      N_('Speed and altitude never earn you more points.'),
      N_('There are no streaks or countdowns, so there\'s no reason to fly in poor weather or when tired.'),
      N_('Points taper after 4 hours of flying in any 12 hours and stop at 5. Each flight stops counting 12 hours after it lands.'),
      N_('Aviant is a game, not a navigation tool or official logbook.'),
    ],
  },
  {
    title: N_('Private by default'), icon: 'lock-closed',
    paragraphs: [
      N_('Your tracks and tail number stay hidden until you choose to share. Your account is private, and you decide whether others can find you.'),
    ],
  },
];
