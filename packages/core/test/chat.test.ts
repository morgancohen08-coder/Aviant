import { describe, expect, it } from 'vitest';
import { REACTIONS, STICKERS, chatDay, chatRuns, emojiOnly, receipt } from '../src/chat.ts';

describe('chat', () => {
  it('has unique stickers and reactions', () => {
    expect(new Set(STICKERS.map((s) => s.id)).size).toBe(STICKERS.length);
    expect(new Set(REACTIONS).size).toBe(REACTIONS.length);
  });

  it('says sent, delivered or seen', () => {
    const me = { is_me: true, delivered_id: 9, read_id: 9 };
    expect(receipt(9, [me, { is_me: false, delivered_id: 0, read_id: 0 }], false)).toBe('Sent');
    expect(receipt(9, [me, { is_me: false, delivered_id: 9, read_id: 3 }], false)).toBe('Delivered');
    expect(receipt(9, [me, { is_me: false, delivered_id: 9, read_id: 12 }], false)).toBe('Seen');
    const group = [me, { is_me: false, delivered_id: 9, read_id: 9 }, { is_me: false, delivered_id: 9, read_id: 2 }, { is_me: false, delivered_id: 0, read_id: 0 }];
    expect(receipt(9, group, true)).toBe('Seen by 1');
    expect(receipt(9, group.map((m) => ({ ...m, read_id: 9 })), true)).toBe('Seen by everyone');
    expect(receipt(9, [me, { is_me: false, delivered_id: 9, read_id: 0 }, { is_me: false, delivered_id: 0, read_id: 0 }], true)).toBe('Delivered');
    expect(receipt(9, [me], true)).toBe('Sent');
  });

  it('groups bubbles into runs with Zulu day headings', () => {
    const now = new Date('2026-12-14T18:00:00Z');
    const runs = chatRuns([
      { id: 1, seed: 'a', at: '2026-12-12T23:58:00Z' },
      { id: 2, seed: 'a', at: '2026-12-13T00:01:00Z' },
      { id: 3, seed: 'a', at: '2026-12-13T00:03:00Z' },
      { id: 4, seed: 'b', at: '2026-12-13T00:04:00Z' },
      { id: 5, seed: 'b', at: '2026-12-14T09:00:00Z' },
      { id: 6, seed: 'b', at: '2026-12-14T09:30:00Z' },
    ], now);
    expect(runs.map((r) => r.day)).toEqual(['Sat, Dec 12', 'Yesterday', null, null, 'Today', null]);
    expect(runs.map((r) => [r.first, r.last])).toEqual([[true, true], [true, false], [false, true], [true, true], [true, true], [true, true]]);
    expect(chatDay('2025-06-01T10:00:00Z', now)).toBe('Sun, Jun 1, 2025');
  });

  it('spots emoji-only messages', () => {
    expect(emojiOnly('✈️')).toBe(true);
    expect(emojiOnly('🔥🔥 ')).toBe(true);
    expect(emojiOnly('👍🏽')).toBe(true);
    expect(emojiOnly('🔥🔥🔥🔥')).toBe(false);
    expect(emojiOnly('nice ✈️')).toBe(false);
    expect(emojiOnly('123')).toBe(false);
    expect(emojiOnly('')).toBe(false);
  });
});
