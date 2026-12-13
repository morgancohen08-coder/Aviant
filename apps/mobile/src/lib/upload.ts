import { trackContentType, type AircraftClass } from '@airspace/core';
import { supabase } from './supabase';

/**
 * Upload a track file to the pilot's private folder and submit it for scoring.
 * Used by the Flights tab (file picker) and by "Send To Aviant" from ForeFlight
 * and other apps. Returns the new flight's id.
 */
export async function uploadTrack(userId: string, bytes: ArrayBuffer | Uint8Array, fileName: string, registration: string, cls: AircraftClass): Promise<string> {
  const safeName = fileName.replace(/[^A-Za-z0-9._-]/g, '_') || 'track.gpx';
  const path = `${userId}/${Date.now()}-${safeName}`;
  const up = await supabase.storage.from('tracks').upload(path, bytes, { contentType: trackContentType(fileName) });
  if (up.error) throw up.error;
  const { data, error } = await supabase.rpc('submit_flight', { p_file_path: path, p_registration: registration.trim() || null, p_class: cls });
  if (error) throw error;
  return data as string;
}
