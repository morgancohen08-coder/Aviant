/**
 * Chat stickers and reactions. The database checks the same lists
 * (`valid_sticker`, the `message_reactions` emoji check); a test keeps them in step.
 * Stickers are original badges drawn by the app (`components/Sticker.tsx`).
 */
export type StickerIcon = 'climb' | 'sun' | 'runway' | 'prop' | 'hex' | 'fuel' | 'goaround' | 'sparkle' | 'pin' | 'check' | 'wind' | 'cloud';

export interface StickerDef {
  id: string;
  label: string;
  icon: StickerIcon;
  /** Badge gradient, top to bottom. */
  from: string;
  to: string;
  /** Tilt in degrees, for a hand-stuck look. */
  tilt: number;
}

export const STICKERS: readonly StickerDef[] = [
  { id: 'wheels-up', label: 'Wheels up', icon: 'climb', from: '#4FA3FF', to: '#1F5FD6', tilt: -6 },
  { id: 'blue-skies', label: 'Blue skies', icon: 'cloud', from: '#8FD3FF', to: '#3C8EEA', tilt: 4 },
  { id: 'nice-landing', label: 'Nice landing!', icon: 'runway', from: '#5ED39A', to: '#1E9460', tilt: -3 },
  { id: 'cavok', label: 'CAVOK', icon: 'sun', from: '#FFD45C', to: '#F29A1F', tilt: 5 },
  { id: 'clear-prop', label: 'Clear prop!', icon: 'prop', from: '#FF8A6B', to: '#E0453A', tilt: -5 },
  { id: 'hex-hunter', label: 'Hex hunter', icon: 'hex', from: '#7C8CFF', to: '#4B3FD1', tilt: 3 },
  { id: 'fuel-stop', label: 'Fuel stop', icon: 'fuel', from: '#FFB35C', to: '#D9701A', tilt: -4 },
  { id: 'go-around', label: 'Go around', icon: 'goaround', from: '#B98CFF', to: '#7A3FD6', tilt: 6 },
  { id: 'greaser', label: 'Greaser', icon: 'sparkle', from: '#FF7FB8', to: '#D63F86', tilt: -7 },
  { id: 'see-you-there', label: 'See you there', icon: 'pin', from: '#52D6D0', to: '#1B8F9E', tilt: 3 },
  { id: 'roger', label: 'Roger', icon: 'check', from: '#6FD46B', to: '#2E9A2A', tilt: -2 },
  { id: 'tailwind', label: 'Tailwind', icon: 'wind', from: '#9DB4C8', to: '#5A7590', tilt: 5 },
];

export const stickerById = (id: string | null | undefined) => STICKERS.find((s) => s.id === id);

/** Quick reactions on a message (one per pilot per message). */
export const REACTIONS = ['❤️', '👍', '😂', '😮', '🔥', '✈️'] as const;

export const MAX_GROUP = 20;
export const MAX_NICKNAME = 30;
export const MAX_GROUP_TITLE = 40;
export const MAX_MESSAGE = 1000;

export interface ReceiptMember { is_me: boolean; delivered_id: number; read_id: number }

/**
 * The line under my latest message: Sent, Delivered or Seen in a direct chat;
 * in a group, Seen by everyone, Seen by N, Delivered or Sent.
 */
export function receipt(id: number, members: readonly ReceiptMember[], group: boolean): string {
  const others = members.filter((m) => !m.is_me);
  if (!others.length) return 'Sent';
  const seen = others.filter((m) => m.read_id >= id).length;
  const got = others.filter((m) => m.delivered_id >= id || m.read_id >= id).length;
  if (!group) return seen ? 'Seen' : got ? 'Delivered' : 'Sent';
  if (seen === others.length) return 'Seen by everyone';
  if (seen) return `Seen by ${seen}`;
  return got ? 'Delivered' : 'Sent';
}

export interface RunMessage { id: number; seed: string; at: string }
export interface RunInfo {
  /** A day heading goes above this message ("Today", "Yesterday", "Sat, Dec 12"; Zulu days). */
  day: string | null;
  /** First and last of a run of messages from one pilot, a few minutes apart. */
  first: boolean;
  last: boolean;
}

const RUN_GAP_MS = 5 * 60_000;

/** Zulu day heading for a message time. */
export function chatDay(iso: string, now = new Date()): string {
  const d = iso.slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  if (d === today) return 'Today';
  if (d === yesterday) return 'Yesterday';
  const date = new Date(`${d}T12:00:00Z`);
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' };
  if (d.slice(0, 4) !== today.slice(0, 4)) opts.year = 'numeric';
  return date.toLocaleDateString('en', opts);
}

/** How each message sits in the thread: day headings and bubble runs. */
export function chatRuns(messages: readonly RunMessage[], now = new Date()): RunInfo[] {
  return messages.map((m, i) => {
    const prev = messages[i - 1];
    const next = messages[i + 1];
    const sameDay = (a?: RunMessage, b?: RunMessage) => !!a && !!b && a.at.slice(0, 10) === b.at.slice(0, 10);
    const joins = (a?: RunMessage, b?: RunMessage) => !!a && !!b && a.seed === b.seed && sameDay(a, b)
      && Math.abs(Date.parse(b.at) - Date.parse(a.at)) <= RUN_GAP_MS;
    return { day: sameDay(prev, m) ? null : chatDay(m.at, now), first: !joins(prev, m), last: !joins(m, next) };
  });
}

/** Only emoji (up to 3), no other text: shown big, without a bubble. */
export function emojiOnly(body: string | null | undefined): boolean {
  if (!body) return false;
  const t = body.replace(/\s+/g, '');
  if (!t || t.length > 24) return false;
  const pics = t.match(/\p{Extended_Pictographic}/gu) ?? [];
  return pics.length > 0 && pics.length <= 3 && /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Emoji_Component}|‍|️)+$/u.test(t) && !/[0-9#*]/.test(t);
}
