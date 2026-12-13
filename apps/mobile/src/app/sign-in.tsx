import { useState } from 'react';
import { ScrollView } from 'react-native';
import { APP_NAME } from '../brand';
import { Button, Card, ErrorText, Field, H, P, Screen } from '../components/ui';
import { supabase } from '../lib/supabase';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const go = async (mode: 'in' | 'up') => {
    setBusy(true); setError('');
    const { error: e } = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password });
    if (e) setError(e.message);
    setBusy(false);
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingVertical: 48 }}>
        <Card>
          <H>{APP_NAME}</H>
          <P muted>Fly, upload your track after landing, and claim the map. A game only: not navigation, not a logbook.</P>
        </Card>
        <Card>
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
          <ErrorText>{error}</ErrorText>
          <Button testID="sign-in" title="Sign in" onPress={() => go('in')} disabled={busy || !email || !password} />
          <Button testID="sign-up" title="Create account" kind="plain" onPress={() => go('up')} disabled={busy || !email || password.length < 8} />
        </Card>
      </ScrollView>
    </Screen>
  );
}
