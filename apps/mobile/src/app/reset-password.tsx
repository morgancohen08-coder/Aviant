import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text } from 'react-native';
import { newPasswordProblem } from '@airspace/core';
import SkyBackdrop from '../components/SkyBackdrop';
import { Button, Card, Column, ErrorText, Field, Screen } from '../components/ui';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { colors, type } from '../theme';
import { t } from '../lib/i18n';

/** Opened from a password reset link: the only screen until the new password is saved (then the app opens) or the pilot backs out (signed out). */
export default function ResetPassword() {
  const { endRecovery } = useSession();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const problem = newPasswordProblem(password, again);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    const { error: e } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (e) { setError(e.code === 'same_password' ? t("Pick a password you haven't used here before.") : e.message); return; }
    endRecovery();
  };

  return (
    <Screen>
      <SkyBackdrop />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 48 }}>
          <Column>
            <Text style={[type.hero, { color: '#FFFFFF', paddingHorizontal: 24, marginBottom: 12 }]}>{t('Set a new password')}</Text>
            <Card style={{ backgroundColor: colors.card }}>
              <Field label={t('New password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" testID="new-password" />
              <Field label={t('New password again')} value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" testID="new-password-again" />
              <ErrorText>{error}</ErrorText>
              <Button testID="save-password" title={t('Save password')} onPress={save} disabled={busy || !password || !again} />
              <Button title={t('Cancel')} kind="plain" onPress={() => { void supabase.auth.signOut(); }} disabled={busy} />
            </Card>
          </Column>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
