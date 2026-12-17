import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, ScrollView, Text, View } from 'react-native';
import { APP_NAME, PRIVACY_URL, TERMS_URL } from '../brand';
import SkyBackdrop from '../components/SkyBackdrop';
import Logo from '../components/Logo';
import { Button, Card, Column, ErrorText, Field, Icon, Screen } from '../components/ui';
import { MIN_PASSWORD_LENGTH } from '@airspace/core';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { colors, type } from '../theme';
import { t } from '../lib/i18n';

/** Web: the confirmation link returns to the site it was sent from (aviant.fly, aviant.pages.dev or a local copy), which Supabase must list under Redirect URLs. Native: Supabase's Site URL. */
function confirmRedirect(): string | undefined {
  return Platform.OS === 'web' && typeof window !== 'undefined' && window.location ? window.location.origin : undefined;
}

export default function SignIn() {
  const { linkError } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(linkError);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState(false);

  // The link opens the website (where the pilot sets the new password), also when asked for from the phone app.
  const sendReset = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: confirmRedirect() });
    // Same answer whether or not the email has an account, so nobody can test which emails are signed up.
    if (e && e.status !== 400 && e.status !== 404) setError(e.message);
    else setSent(true);
    setBusy(false);
  };

  const go = async (mode: 'in' | 'up') => {
    setBusy(true); setError('');
    const { error: e } = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: confirmRedirect() } });
    if (e) setError(e.message);
    setBusy(false);
  };

  return (
    <Screen>
      <SkyBackdrop />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 48 }}>
          <Column>
            <View style={{ paddingHorizontal: 24, marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ width: 52, height: 52, borderRadius: 14, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
                  <Logo size={38} tone="light" />
                </View>
                <Text style={[type.hero, { color: '#FFFFFF' }]}>{APP_NAME}</Text>
              </View>
              <Text style={{ color: '#FFFFFF', fontSize: 22, fontWeight: '800', marginTop: 18, lineHeight: 28 }}>{t('Every flight paints the map.')}</Text>
              <Text style={{ color: '#FFFFFFDD', fontSize: 16, marginTop: 6, lineHeight: 22 }}>{t('Claim hexes, collect airports and hold your ground with your club. Upload after you land. A game only: not navigation, not a logbook.')}</Text>
            </View>
            <Card style={{ backgroundColor: colors.card }}>
              <Field label={t('Email')} value={email} onChangeText={(v) => { setEmail(v); setSent(false); }} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
              {forgot ? (
                <>
                  {sent ? <Text testID="reset-sent" style={{ color: colors.text, fontSize: 15, lineHeight: 21, marginBottom: 8 }}>{t('If that email has an account, a link to set a new password is on its way.')}</Text> : null}
                  <ErrorText>{error}</ErrorText>
                  <Button testID="send-reset" title={sent ? t('Send again') : t('Send reset link')} onPress={sendReset} disabled={busy || !email.includes('@')} />
                  <Button testID="back-to-sign-in" title={t('Back to sign in')} kind="plain" onPress={() => { setForgot(false); setSent(false); setError(''); }} />
                </>
              ) : (
                <>
                  <Field label={t('Password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
                  <ErrorText>{error}</ErrorText>
                  <Button testID="sign-in" title={t('Sign in')} onPress={() => go('in')} disabled={busy || !email || !password} />
                  <Button testID="sign-up" title={t('Create account')} kind="plain" onPress={() => go('up')} disabled={busy || !email || password.length < MIN_PASSWORD_LENGTH} />
                  <Button testID="forgot-password" title={t('Forgot password?')} kind="plain" onPress={() => { setForgot(true); setError(''); }} />
                  <Text style={{ color: colors.muted, fontSize: 12, marginTop: 8, textAlign: 'center' }}>{t('Passwords need at least {n} characters.', { n: MIN_PASSWORD_LENGTH })}</Text>
                </>
              )}
              {TERMS_URL || PRIVACY_URL ? (
                <View style={{ flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                  {TERMS_URL ? <Button kind="plain" title={t('Terms of use')} onPress={() => Linking.openURL(TERMS_URL)} /> : null}
                  {PRIVACY_URL ? <Button kind="plain" title={t('Privacy policy')} onPress={() => Linking.openURL(PRIVACY_URL)} /> : null}
                </View>
              ) : null}
            </Card>
          </Column>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
