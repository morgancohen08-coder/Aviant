import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** The few storage and auth operations the worker needs. Swappable in tests. */
export interface Storage {
  download(path: string): Promise<Uint8Array>;
  /** Removes files from the tracks bucket, or from another bucket (post or message photos). */
  remove(paths: string[], bucket?: string): Promise<void>;
  /** Every file under a folder (one level of nesting, as uploads use). */
  list(folder: string): Promise<string[]>;
  deleteUser(userId: string): Promise<void>;
}

export const TRACKS_BUCKET = 'tracks';
export const POST_PHOTOS_BUCKET = 'post-photos';
export const MESSAGE_PHOTOS_BUCKET = 'message-photos';
/** Buckets a delete_file job may name; anything else means the tracks bucket. */
export const FILE_BUCKETS = [TRACKS_BUCKET, POST_PHOTOS_BUCKET, MESSAGE_PHOTOS_BUCKET] as const;

/** Service-role client. Server only: the service key must never reach the app. */
export function supabaseStorage(url: string, serviceKey: string): Storage & { client: SupabaseClient } {
  const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const bucket = () => client.storage.from(TRACKS_BUCKET);
  return {
    client,
    async download(path) {
      const { data, error } = await bucket().download(path);
      if (error) throw new Error(`download ${path}: ${error.message}`);
      return new Uint8Array(await data.arrayBuffer());
    },
    async remove(paths, name = TRACKS_BUCKET) {
      if (!paths.length) return;
      const { error } = await client.storage.from(name).remove(paths);
      if (error) throw new Error(`remove: ${error.message}`);
    },
    async list(folder) {
      const out: string[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await bucket().list(folder, { limit: 1000, offset });
        if (error) throw new Error(`list ${folder}: ${error.message}`);
        out.push(...data.map((f) => `${folder}/${f.name}`));
        if (data.length < 1000) return out;
      }
    },
    async deleteUser(userId) {
      const { error } = await client.auth.admin.deleteUser(userId);
      if (error && !/not found/i.test(error.message)) throw new Error(`delete user: ${error.message}`);
    },
  };
}
