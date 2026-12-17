import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { parseAuthLink } from '@airspace/core';
import { supabase } from './supabase';
import { t } from './i18n';

interface SessionState {
  session: Session | null;
  loading: boolean;
  /** Whether this account has accepted the first-run welcome (null while unknown). */
  onboarded: boolean | null;
  markOnboarded: () => Promise<void>;
  /** Signed in from a password reset link: the app shows only "Set a new password" until it's saved or cancelled. */
  recovering: boolean;
  endRecovery: () => void;
  /** Password accepted but the account has an authenticator: the app shows only the code step until it's entered (null while unknown). */
  needsCode: boolean | null;
  /** Why an email link that opened the website didn't work, shown on sign-in. */
  linkError: string;
}
const Ctx = createContext<SessionState>({ session: null, loading: true, onboarded: null, markOnboarded: async () => {}, recovering: false, endRecovery: () => {}, needsCode: null, linkError: '' });

/** Website only: the part after `#` that a Supabase email link brought, removed from the address bar once read so a reload or a shared link never reuses it. */
function takeLinkHash(): string {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.location?.hash) return '';
  const hash = window.location.hash;
  if (!parseAuthLink(hash)) return '';
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return hash;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [needsCode, setNeedsCode] = useState<boolean | null>(null);
  const userId = session?.user.id;
  const token = session?.access_token;
  // Read from the session's own token and factors, so it changes as soon as the code is accepted.
  useEffect(() => {
    if (!token) { setNeedsCode(null); return; }
    let live = true;
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data }) => {
      if (live) setNeedsCode(!!data && data.currentLevel === 'aal1' && data.nextLevel === 'aal2');
    });
    return () => { live = false; };
  }, [token]);
  useEffect(() => {
    // The server refuses every read until the code is entered.
    if (!userId || needsCode !== false) { setOnboarded(null); return; }
    let live = true;
    supabase.from('profiles').select('onboarded_at').eq('id', userId).maybeSingle().then(({ data, error }) => {
      // If the profile can't be read, don't block the app behind the welcome.
      if (live) setOnboarded(error ? true : !!(data as { onboarded_at: string | null } | null)?.onboarded_at);
    });
    return () => { live = false; };
  }, [userId, needsCode]);
  const markOnboarded = async () => {
    if (!userId) return;
    const { error } = await supabase.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', userId);
    if (error) throw error;
    setOnboarded(true);
  };
  useEffect(() => {
    const start = async () => {
      const link = parseAuthLink(takeLinkHash());
      if (link?.kind === 'error') setLinkError(link.message);
      if (link?.kind === 'recovery') {
        const { error } = await supabase.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken });
        if (error) setLinkError(t('That link has expired or was already used. Ask for a new one.'));
        else setRecovering(true);
      }
      const { data } = await supabase.auth.getSession();
      setSession(data.session);
      setLoading(false);
    };
    void start();
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') setRecovering(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const endRecovery = () => setRecovering(false);
  return <Ctx.Provider value={{ session, loading, onboarded, markOnboarded, recovering, endRecovery, needsCode, linkError }}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx);
