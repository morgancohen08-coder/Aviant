/**
 * While we test, coins are off and every shop item is free to wear
 * (`game_settings.shop_open_for_testing`, read through the
 * `shop_open_for_testing()` function so the server decides). The shop explains
 * this once per device.
 */
import { supabase } from './supabase';

export async function shopOpenForTesting(): Promise<boolean> {
  const { data, error } = await supabase.rpc('shop_open_for_testing');
  return !error && data === true;
}

const NOTICE_KEY = 'aviant.shopTestingNotice.v1';
export function shopNoticeSeen(): boolean {
  try { return globalThis.localStorage?.getItem(NOTICE_KEY) === '1'; } catch { return false; }
}
export function markShopNoticeSeen() {
  try { globalThis.localStorage?.setItem(NOTICE_KEY, '1'); } catch { /* storage blocked: the notice shows again next time */ }
}
