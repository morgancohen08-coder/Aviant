/**
 * Flight posts: up to 4 photos and a caption on a scored flight, shown to the
 * pilot's followers (the server decides who; see the flight_posts migration).
 *
 * Photos are shrunk on the phone before upload so a post stays small on the
 * free storage plan: the long side at most 1440 px, JPEG at 72%, usually
 * 150 to 400 KB each. Re-encoding also drops the camera's EXIF data, so no GPS
 * position or device details leave the phone. The bucket refuses anything
 * that isn't a JPEG or is over 1 MB.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { PRIVACY_URL } from '../brand';
import { supabase } from './supabase';
import { t } from './i18n';

export const MAX_PHOTOS = 4;
export const MAX_CAPTION = 500;
const LONG_SIDE = 1440;
const MAX_BYTES = 1_000_000;

export interface PostPhoto { path: string; w: number | null; h: number | null }
export interface Post {
  id: string; seed: string; display_name: string; emblem: unknown; title_id: string | null;
  is_mine: boolean; hidden: boolean; caption: string; show_map: boolean;
  photos: PostPhoto[]; published_at: string;
  flight: { day: string | null; airborne_km: number | null; airborne_sec: number | null; hexes: number | null; airports: string[] | null };
  route: [number, number][][] | null;
  cells: string[] | null;
  /** Likes and comments, filled in by loadPosts (post_social). */
  likes?: number; liked?: boolean; comments?: number;
}

/** A photo picked and shrunk, ready to upload. */
export interface ReadyPhoto { uri: string; width: number; height: number; bytes: Uint8Array }

/** Opens the photo library for up to `max` pictures (no videos). Null if the pilot cancels. */
export async function pickPhotos(max: number): Promise<ImagePicker.ImagePickerAsset[] | null> {
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsMultipleSelection: max > 1, selectionLimit: max, quality: 1, exif: false,
  });
  return r.canceled ? null : r.assets.slice(0, max);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Shrinks one picked photo to a JPEG under the size cap (tries lower quality if needed). */
export async function shrinkPhoto(asset: { uri: string; width: number; height: number }): Promise<ReadyPhoto> {
  const long = Math.max(asset.width, asset.height);
  const ctx = ImageManipulator.manipulate(asset.uri);
  if (long > LONG_SIDE) ctx.resize(asset.width >= asset.height ? { width: LONG_SIDE } : { height: LONG_SIDE });
  const img = await ctx.renderAsync();
  for (const compress of [0.72, 0.55, 0.4]) {
    const saved = await img.saveAsync({ compress, format: SaveFormat.JPEG, base64: true });
    const bytes = fromBase64(saved.base64 ?? '');
    if (bytes.length && bytes.length <= MAX_BYTES) return { uri: saved.uri, width: saved.width, height: saved.height, bytes };
  }
  throw new Error(t('That photo is too large to post. Try another.'));
}

/** Creates the post, uploads its photos, then publishes it. Cleans up if anything fails. */
export async function publishPost(flightId: string, caption: string, showMap: boolean, photos: ReadyPhoto[], onProgress?: (done: number) => void): Promise<string> {
  const made = await supabase.rpc('create_post', { p_flight: flightId, p_caption: caption.trim(), p_show_map: showMap, p_photos: photos.length });
  if (made.error) throw new Error(made.error.message);
  const id = made.data as string;
  try {
    for (let n = 0; n < photos.length; n++) {
      const up = await supabase.storage.from('post-photos').upload(`${id}/${n}.jpg`, photos[n]!.bytes, { contentType: 'image/jpeg' });
      if (up.error) throw new Error(up.error.message);
      onProgress?.(n + 1);
    }
    const pub = await supabase.rpc('publish_post', { p_post: id, p_sizes: photos.map((p) => ({ w: p.width, h: p.height })) });
    if (pub.error) throw new Error(pub.error.message);
    return id;
  } catch (e) {
    await supabase.rpc('delete_post', { p_post: id });
    throw e;
  }
}

/** Feed filters: everything you may see, routes near your home airport, or yours. */
export type FeedScope = 'all' | 'near' | 'mine';

/** A page of posts: the feed (no seed), one pilot's posts (seed), or one post (post). */
export async function loadPosts(opts: { seed?: string; before?: string; post?: string; scope?: FeedScope } = {}): Promise<Post[]> {
  const { data, error } = await supabase.rpc('feed', { p_seed: opts.seed ?? null, p_before: opts.before ?? null, p_limit: 20, p_post: opts.post ?? null, p_scope: opts.scope ?? 'all' });
  if (error) throw new Error(error.message);
  const posts = (data as Post[] | null) ?? [];
  if (!posts.length) return posts;
  // Likes and comment counts in one call for the page; a failure leaves them at zero.
  const social = await supabase.rpc('post_social', { p_posts: posts.map((p) => p.id) });
  const by = new Map(((social.data as { post_id: string; likes: number; liked: boolean; comments: number }[] | null) ?? []).map((r) => [r.post_id, r]));
  return posts.map((p) => ({ ...p, likes: by.get(p.id)?.likes ?? 0, liked: by.get(p.id)?.liked ?? false, comments: by.get(p.id)?.comments ?? 0 }));
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const likePost = (id: string, like: boolean) => rpc<void>('like_post', { p_post: id, p_like: like });

export interface PostComment { id: number; seed: string; name: string; emblem: unknown; body: string; at: string; mine: boolean; can_delete: boolean }
export const MAX_COMMENT = 500;
export const loadComments = (post: string) => rpc<PostComment[]>('post_comments', { p_post: post }).then((c) => c ?? []);
export const addComment = (post: string, body: string) => rpc<number>('add_comment', { p_post: post, p_body: body.trim() });
export const deleteComment = (id: number) => rpc<void>('delete_comment', { p_id: id });
export async function reportComment(id: number, note: string): Promise<string | null> {
  const { error } = await supabase.rpc('report_content', { p_kind: 'comment', p_ref: String(id), p_reason: 'comment', p_note: note.trim() || null });
  return error?.message ?? null;
}

/** Sends the post into a chat. Recipients see it only if they may see the post themselves. */
export const sharePostInChat = (conv: string, post: string) => rpc<number>('share_post', { p_conv: conv, p_post: post });

/**
 * The post's link for other apps. It opens the same post, under the same rule
 * (followers who may see it), so sharing never widens who can see a post.
 */
export function postLink(id: string): string {
  // The website links to itself (also on aviant.pages.dev or a test build); the app to the public site.
  const here = (globalThis as { location?: { origin?: string } }).location?.origin;
  const site = here && /^https?:/.test(here) ? here : PRIVACY_URL ? new URL(PRIVACY_URL).origin : 'https://aviant.fly';
  return `${site}/post/${id}`;
}

// Signed photo links last an hour; kept for 50 minutes so scrolling back doesn't refetch.
const signed = new Map<string, { url: string; until: number }>();
/** Short-lived links to photos the server lets this pilot see. */
export async function photoUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const need = paths.filter((p) => (signed.get(p)?.until ?? 0) <= now);
  if (need.length) {
    const { data } = await supabase.storage.from('post-photos').createSignedUrls(need, 3600);
    for (const d of data ?? []) if (d.signedUrl && d.path) signed.set(d.path, { url: d.signedUrl, until: now + 50 * 60_000 });
  }
  return Object.fromEntries(paths.flatMap((p) => (signed.has(p) ? [[p, signed.get(p)!.url]] : [])));
}

export async function deletePost(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_post', { p_post: id });
  return error?.message ?? null;
}

export async function reportPost(id: string, note: string): Promise<string | null> {
  const { error } = await supabase.rpc('report_content', { p_kind: 'post', p_ref: id, p_reason: 'post', p_note: note.trim() || null });
  return error?.message ?? null;
}

/** "1 h 05 min", or "" when unknown. */
export function aloft(sec: number | null): string {
  if (!sec) return '';
  return `${Math.floor(sec / 3600)} h ${String(Math.round((sec % 3600) / 60)).padStart(2, '0')} min`;
}

/** "2 h ago", "3 d ago", or the Zulu date. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return t('just now');
  if (s < 3600) return t('{n} min ago', { n: Math.floor(s / 60) });
  if (s < 86_400) return t('{n} h ago', { n: Math.floor(s / 3600) });
  if (s < 7 * 86_400) return t('{n} d ago', { n: Math.floor(s / 86_400) });
  return iso.slice(0, 10);
}
