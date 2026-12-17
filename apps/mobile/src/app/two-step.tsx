import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text } from 'react-native';
import { cleanCode } from '@airspace/core';
import SkyBackdrop from '../components/SkyBackdrop';
import { Button, Card, Column, ErrorText, Field, Screen } from '../components/ui';
import { supabase } from '../lib/supabase';
import { colors, type } from '../theme';
import { t } from '../lib/i18n';

/** After the password, for accounts with two-step sign-in: the code from the authenticator app. The app opens once Supabase accepts it. */
export default function TwoStep() {
  const [factorId, setFactorId] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.mfa.listFactors().then(({ data, error: e }) => {
      if (e) { setError(e.message); return; }
      const f = data?.totp.find((x) => x.status === 'verified');
      if (f) setFactorId(f.id);
    });
  }, []);

  const verify = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    setBusy(false);
    if (e) { setError(e.code === 'mfa_verification_failed' ? t("That code didn't match. Try the newest one.") : e.message); setCode(''); }
  };

  return (
    <Screen>
      <SkyBackdrop />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 48 }}>
          <Column>
            <Text style={[type.hero, { color: '#FFFFFF', paddingHorizontal: 24, marginBottom: 12 }]}>{t('Enter your code')}</Text>
            <Card style={{ backgroundColor: colors.card }}>
              <Field testID="two-step-code" label={t('6-digit code from your authenticator app')} value={code} onChangeText={(v) => setCode(cleanCode(v))}
                keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={7} autoFocus onSubmitEditing={() => { if (code.length === 6 && factorId) void verify(); }} />
              <ErrorText>{error}</ErrorText>
              <Button testID="two-step-verify" title={t('Continue')} onPress={verify} disabled={busy || !factorId || code.length !== 6} />
              <Button title={t('Cancel')} kind="plain" onPress={() => { void supabase.auth.signOut(); }} disabled={busy} />
            </Card>
          </Column>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
