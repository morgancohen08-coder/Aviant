/**
 * Chats: direct messages between pilots who follow each other, and groups of
 * friends. Who may read or write is decided on the server. Photos are shrunk
 * on the phone like post photos (long side 1440 px, JPEG, no EXIF) into the
 * private message-photos bucket at <conversation id>/<random id>.jpg.
 */
import type { ReceiptMember } from '@airspace/core';
import type { ReadyPhoto } from './posts';
import { supabase } from './supabase';
import { locale, t } from './i18n';

export interface Conversation {
  id: string; kind: 'direct' | 'group'; title: string; seed: string | null; display_name: string | null; emblem: unknown;
  members: number; last_body: string; last_mine: boolean; last_sender: string; last_at: string; unread: number; can_message: boolean;
}
export interface Member extends ReceiptMember { seed: string; name: string; display_name: string; nickname: string | null; emblem: unknown }
export interface Reaction { emoji: string; mine: boolean }
export interface Message {
  id: number; seed: string; mine: boolean; kind: 'text' | 'sticker' | 'photo' | 'post'; body: string | null; sticker: string | null;
  photo: { path: string; w: number | null; h: number | null } | null; removed: boolean; at: string; reactions: Reaction[];
  /** A shared flight post, as this pilot may see it (null when it isn't theirs to see, or was deleted). */
  post?: SharedPost | null;
}
export interface SharedPost {
  id: string; seed: string; name: string; emblem: unknown; caption: string;
  photo: { path: string; w: number | null; h: number | null } | null; km: number | null; hexes: number | null;
}
export interface Thread { id: string; kind: 'direct' | 'group'; title: string; seed: string | null; can_message: boolean; members: Member[]; messages: Message[] }
export interface Friend { seed: string; display_name: string; name: string; emblem: unknown }

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** A pilot's seed is 32 hex characters; a conversation id is a UUID. */
export const isSeed = (id: string) => /^[0-9a-f]{32}$/.test(id);

export const conversations = () => call<Conversation[]>('my_conversations');
export const unreadMessages = () => call<number>('unread_messages');
export const markDelivered = () => call<void>('messages_delivered').catch(() => undefined);
export const openDirect = (seed: string) => call<string>('open_direct', { p_seed: seed });
export const thread = (conv: string, before?: number) => call<Thread>('conversation', { p_conv: conv, p_before: before ?? null });
export const sendText = (conv: string, body: string) => call<number>('send_message', { p_conv: conv, p_body: body });
export const sendSticker = (conv: string, sticker: string) => call<number>('send_message', { p_conv: conv, p_kind: 'sticker', p_sticker: sticker });
export const react = (id: number, emoji: string | null) => call<void>('react_message', { p_id: id, p_emoji: emoji });
export const friends = () => call<Friend[]>('messageable_pilots');
export const createGroup = (title: string, seeds: string[]) => call<string>('create_group', { p_title: title, p_seeds: seeds });
export const addMembers = (conv: string, seeds: string[]) => call<void>('add_group_members', { p_conv: conv, p_seeds: seeds });
export const leaveGroup = (conv: string) => call<void>('leave_group', { p_conv: conv });
export const renameGroup = (conv: string, title: string) => call<void>('rename_group', { p_conv: conv, p_title: title });
export const setNickname = (seed: string, nickname: string | null) => call<void>('set_nickname', { p_seed: seed, p_nickname: nickname });

export async function reportMessage(id: number, note: string): Promise<string | null> {
  const { error } = await supabase.rpc('report_content', { p_kind: 'message', p_ref: String(id), p_reason: 'message', p_note: note.trim() || null });
  return error?.message ?? null;
}

function uuid(): string {
  const b = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6]! & 0x0f) | 0x40; b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Uploads a shrunk photo, then sends it. */
export async function sendPhoto(conv: string, photo: ReadyPhoto): Promise<number> {
  const path = `${conv}/${uuid()}.jpg`;
  const up = await supabase.storage.from('message-photos').upload(path, photo.bytes, { contentType: 'image/jpeg' });
  if (up.error) throw new Error(up.error.message);
  return call<number>('send_message', { p_conv: conv, p_kind: 'photo', p_photo: path, p_w: photo.width, p_h: photo.height });
}

// Signed links last an hour; kept for 50 minutes.
const signed = new Map<string, { url: string; until: number }>();
export async function chatPhotoUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const need = paths.filter((p) => (signed.get(p)?.until ?? 0) <= now);
  if (need.length) {
    const { data } = await supabase.storage.from('message-photos').createSignedUrls(need, 3600);
    for (const d of data ?? []) if (d.signedUrl && d.path) signed.set(d.path, { url: d.signedUrl, until: now + 50 * 60_000 });
  }
  return Object.fromEntries(paths.flatMap((p) => (signed.has(p) ? [[p, signed.get(p)!.url]] : [])));
}

/** "14:05Z" today, else "Dec 12". Zulu, like the rest of the app. */
export function msgTime(iso: string, now = new Date()): string {
  return iso.slice(0, 10) === now.toISOString().slice(0, 10) ? `${iso.slice(11, 16)}Z`
    : new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** "now", "5m", "3h", "2d", "3w": short, like a chat list. */
export function shortAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return t('now');
  if (s < 3600) return t('{n}m', { n: Math.floor(s / 60) });
  if (s < 86_400) return t('{n}h', { n: Math.floor(s / 3600) });
  if (s < 7 * 86_400) return t('{n}d', { n: Math.floor(s / 86_400) });
  return t('{n}w', { n: Math.floor(s / (7 * 86_400)) });
}
