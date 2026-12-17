/** Follow requests, followers and notifications. Who may do what is decided on the server. */
import { supabase } from './supabase';
import { t } from './i18n';

export interface PilotRow { seed: string; display_name: string; emblem: unknown; title_id?: string | null }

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

export interface Notification {
  id: number; kind: 'follow_request' | 'follow_accepted' | 'new_follower' | 'message' | 'post_like' | 'post_comment';
  seed: string; display_name: string; emblem: unknown; at: string; read: boolean; preview: string | null; following: boolean;
  conversation: string | null; group: string | null; post?: string | null;
}
export const notifications = (before?: number) => call<Notification[]>('my_notifications', { p_before: before ?? null });
export const readNotifications = () => call<void>('read_notifications');
export const followCounts = () => call<{ followers: number; following: number; requests: number }>('my_follow_counts');
