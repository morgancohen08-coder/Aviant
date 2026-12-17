import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import { t } from './i18n';

interface SessionState {
  session: Session | null;
  loading: boolean;
  /** Whether this account has accepted the first-run welcome (null while unknown). */
  onboarded: boolean | null;
  markOnboarded: () => Promise<void>;
}
const Ctx = createContext<SessionState>({ session: null, loading: true, onboarded: null, markOnboarded: async () => {} });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) { setOnboarded(null); return; }
    let live = true;
    supabase.from('profiles').select('onboarded_at').eq('id', userId).maybeSingle().then(({ data, error }) => {
      // If the profile can't be read, don't block the app behind the welcome.
      if (live) setOnboarded(error ? true : !!(data as { onboarded_at: string | null } | null)?.onboarded_at);
    });
    return () => { live = false; };
  }, [userId]);
  const markOnboarded = async () => {
    if (!userId) return;
    const { error } = await supabase.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', userId);
    if (error) throw error;
    setOnboarded(true);
  };
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return <Ctx.Provider value={{ session, loading, onboarded, markOnboarded }}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx);
