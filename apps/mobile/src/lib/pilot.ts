import { emblemOrDefault, type Emblem } from '@airspace/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useSession } from './session';
import { supabase } from './supabase';

/** The signed-in pilot's display name and emblem (for share cards and the profile). */
export function useMyPilot(): { name: string; emblem: Emblem } | null {
  const { session } = useSession();
  const [pilot, setPilot] = useState<{ name: string; emblem: Emblem } | null>(null);
  useFocusEffect(useCallback(() => {
    supabase.from('profiles').select('display_name, emblem').single().then(({ data }) => {
      if (data) setPilot({ name: data.display_name, emblem: emblemOrDefault(data.emblem, session?.user.id ?? 'me') });
    });
  }, [session]));
  return pilot;
}
