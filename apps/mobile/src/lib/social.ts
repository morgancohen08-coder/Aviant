/** Follow requests, followers and messages. Who may do what is decided on the server. */
import { supabase } from './supabase';

export interface PilotRow { seed: string; display_name: string; emblem: unknown; title_id?: string | null }
export interface Conversation extends PilotRow { last_body: string; last_mine: boolean; last_at: string; unread: number; can_message: boolean }
export interface Message { id: number; mine: boolean; body: string | null; removed: boolean; at: string }
export interface Thread { seed: string; display_name: string; emblem: unknown; can_message: boolean; their_read_id: number; messages: Message[] }

export const MAX_MESSAGE = 1000;

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** 'following', 'requested' or 'unfollowed'. */
export const follow = (seed: string, on: boolean) => call<string>('follow_pilot', { p_seed: seed, p_follow: on });
export const followRequests = () => call<PilotRow[]>('my_follow_requests');
export const answerRequest = (seed: string, accept: boolean) => call<void>('answer_follow_request', { p_seed: seed, p_accept: accept });
export const followers = () => call<(PilotRow & { follows_back: boolean })[]>('my_followers');
export const removeFollower = (seed: string) => call<void>('remove_follower', { p_seed: seed });

export const conversations = () => call<Conversation[]>('my_conversations');
export const unreadMessages = () => call<number>('unread_messages');
export const thread = (seed: string, before?: number) => call<Thread>('conversation', { p_seed: seed, p_before: before ?? null });
export const sendMessage = (seed: string, body: string) => call<number>('send_message', { p_seed: seed, p_body: body });
export async function reportMessage(id: number, note: string): Promise<string | null> {
  const { error } = await supabase.rpc('report_content', { p_kind: 'message', p_ref: String(id), p_reason: 'message', p_note: note.trim() || null });
  return error?.message ?? null;
}

/** "14:05Z" today, else "Dec 12". Zulu, like the rest of the app. */
export function msgTime(iso: string, now = new Date()): string {
  return iso.slice(0, 10) === now.toISOString().slice(0, 10) ? `${iso.slice(11, 16)}Z`
    : new Date(iso).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export interface Notification {
  id: number; kind: 'follow_request' | 'follow_accepted' | 'new_follower' | 'message';
  seed: string; display_name: string; emblem: unknown; at: string; read: boolean; preview: string | null; following: boolean;
}
export const notifications = (before?: number) => call<Notification[]>('my_notifications', { p_before: before ?? null });
export const readNotifications = () => call<void>('read_notifications');
export const followCounts = () => call<{ followers: number; following: number; requests: number }>('my_follow_counts');
