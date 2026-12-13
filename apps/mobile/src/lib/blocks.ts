/** Pilots this user has blocked: hidden from their boards and crowns. */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

export interface BlockedPilot { seed: string; display_name: string; emblem: unknown }

export function useBlocks() {
  const [list, setList] = useState<BlockedPilot[]>([]);
  const reload = useCallback(async () => {
    const { data } = await supabase.rpc('my_blocks');
    setList((data as BlockedPilot[] | null) ?? []);
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { list, seeds: new Set(list.map((b) => b.seed)), reload };
}

export async function setBlocked(seed: string, block: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('block_pilot', { p_seed: seed, p_block: block });
  return error?.message ?? null;
}
