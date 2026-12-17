/**
 * Messages the server writes in English (database errors raised by our SQL
 * functions, and Supabase Auth's sign-in errors), shown in the pilot's
 * language by ErrorText. Fixed ones are listed so the i18n test checks each
 * has a translation; the few with a number in them are rebuilt below. Keep in
 * step with `raise exception` in supabase/migrations (the test checks that too).
 */
import { N_, t, tMaybe } from './i18n';

export const SERVER_MESSAGES = [
  N_('A group can have up to 20 pilots.'),
  N_('A photo didn\'t finish uploading. Please try again.'),
  N_('A post can have up to 4 photos.'),
  N_('Enter the code from your authenticator app first.'),
  N_('Already collected.'),
  N_('Coins are off while we test: every item is already free to wear.'),
  N_('Comments can be up to 500 characters.'),
  N_('Crowns are counted by month. Pick this month or all time.'),
  N_('Give the group a name.'),
  N_('Group names can be 1 to 40 characters.'),
  N_('Group names can be up to 40 characters.'),
  N_('Messages can be up to 1,000 characters.'),
  N_('Nicknames can be up to 30 characters.'),
  N_('No other challenges left this week.'),
  N_('No such challenge this week.'),
  N_('Not done yet.'),
  N_('Not enough coins yet.'),
  N_('Only a scored flight you uploaded can have crew.'),
  N_('Pick at least two friends.'),
  N_('Something in that bio isn\'t allowed on Aviant. Please change it.'),
  N_('Something in that caption isn\'t allowed on Aviant. Please change it.'),
  N_('Something in that comment isn\'t allowed on Aviant. Please change it.'),
  N_('Something in that message isn\'t allowed on Aviant. Please change it.'),
  N_('Something in that name isn\'t allowed on Aviant. Please change it.'),
  N_('Something in that nickname isn\'t allowed on Aviant. Please change it.'),
  N_('That club code isn\'t valid. Check it with the club.'),
  N_('That colour is still locked.'),
  N_('That crew code isn\'t valid or has expired. Ask the pilot for a new one.'),
  N_('That frame is still locked.'),
  N_('That isn\'t in today\'s shop.'),
  N_('That month isn\'t valid.'),
  N_('That name isn\'t allowed on Aviant. Please pick another.'),
  N_('That one is already collected.'),
  N_('That photo didn\'t upload. Try again.'),
  N_('That request is no longer there.'),
  N_('That title is still locked.'),
  N_('That\'s 20 posts today. Try again tomorrow.'),
  N_('That\'s a lot of comments this hour. Try again a little later.'),
  N_('That\'s a lot of follow requests today. Try again tomorrow.'),
  N_('That\'s a lot of messages this hour. Try again a little later.'),
  N_('That\'s a lot of new groups today. Try again tomorrow.'),
  N_('That\'s a lot of uploads at once. Try the rest a little later.'),
  N_('There\'s already a club with that name.'),
  N_('There\'s no crew member on this flight you can remove.'),
  N_('This flight already has its crew member.'),
  N_('This pilot keeps their profile private.'),
  N_('This post isn\'t available.'),
  N_('Today\'s gift is already open. Come back tomorrow (Zulu).'),
  N_('We couldn\'t find that comment.'),
  N_('We couldn\'t find that conversation.'),
  N_('We couldn\'t find that group.'),
  N_('We couldn\'t find that message.'),
  N_('We couldn\'t find that pilot or club.'),
  N_('We couldn\'t find that pilot.'),
  N_('We couldn\'t find that post.'),
  N_('We couldn\'t find that sticker.'),
  N_('We couldn\'t send that.'),
  N_('Write something first.'),
  N_('You already have a flight at that time, so you can\'t also be crew on this one.'),
  N_('You already have it.'),
  N_('You can add pilots who follow you and whom you follow.'),
  N_('You can message pilots who follow you and whom you follow.'),
  N_('You can post a flight once it\'s scored.'),
  N_('You can\'t block yourself.'),
  N_('You can\'t follow yourself.'),
  N_('You can\'t report yourself.'),
  N_('You follow 500 pilots already.'),
  N_('You uploaded this flight, so you\'re already on it.'),
  N_('You\'re already in a club. Leave it first to join another.'),
  N_('You\'re already in a club. Leave it first to start a new one.'),
  N_('You\'re not in this group any more.'),
  N_('You\'ve already posted this flight. Edit or delete that post instead.'),
  N_('You\'ve sent a lot of reports today. Thanks: we\'ll look at them. Try again tomorrow.'),
  N_('Your account can\'t comment right now.'),
  N_('Your account can\'t join the competitive map right now. Contact support if you think this is a mistake.'),
];

/** Supabase Auth's English errors that pilots can hit while signing in or up. */
export const AUTH_MESSAGES = [
  N_('Invalid login credentials'),
  N_('User already registered'),
  N_('Email not confirmed'),
  N_('Password should be at least 6 characters.'),
  N_('Unable to validate email address: invalid format'),
  N_('Email rate limit exceeded'),
  N_('Signup requires a valid password'),
  N_('Anonymous sign-ins are disabled'),
  N_('Signups not allowed for this instance'),
];

/** The item word in "Get that symbol in the shop first." */
export const SHOP_ITEM_WORDS = [N_('symbol'), N_('shape'), N_('finish'), N_('color')];

export function serverText(message: string): string {
  let m: RegExpMatchArray | null;
  if ((m = message.match(/^That club is full \((\d+) pilots\)\.$/))) return t('That club is full ({n} pilots).', { n: m[1] });
  if ((m = message.match(/^Not enough coins for another swap \((\d+) needed\)\.$/))) return t('Not enough coins for another swap ({n} needed).', { n: m[1] });
  if ((m = message.match(/^Get that (.+) in the shop first\.$/))) return t('Get that {item} in the shop first.', { item: tMaybe(m[1]) });
  return tMaybe(message);
}
