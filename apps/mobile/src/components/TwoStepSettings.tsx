import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { cleanCode, qrSvgMarkup } from '@airspace/core';
import { APP_NAME } from '../brand';
import { supabase } from '../lib/supabase';
import { colors } from '../theme';
import { Button, ErrorText, Field, Loading } from './ui';
import { t } from '../lib/i18n';

interface Pending { factorId: string; qr: string; secret: string; uri: string }

/** Settings › Two-step sign-in: add an authenticator app (scan or open the link, then type one code to confirm) or remove it. */
export default function TwoStepSettings() {
  const [on, setOn] = useState<{ factorId: string } | null | undefined>(undefined);
  const [pending, setPending] = useState<Pending | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.auth.mfa.listFactors();
    if (e) { setError(e.message); setOn(null); return; }
    const f = data?.totp.find((x) => x.status === 'verified');
    setOn(f ? { factorId: f.id } : null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const start = async () => {
    setBusy(true); setError('');
    // A setup that was started and never confirmed would block a new one.
    const { data: list } = await supabase.auth.mfa.listFactors();
    for (const f of list?.all ?? []) {
      if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error: e } = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: APP_NAME, friendlyName: APP_NAME });
    setBusy(false);
    if (e || !data) { setError(e?.message ?? t("Couldn't start. Try again.")); return; }
    setPending({ factorId: data.id, qr: qrSvgMarkup(data.totp.qr_code), secret: data.totp.secret, uri: data.totp.uri });
  };

  const confirm = async () => {
    if (!pending) return;
    setBusy(true); setError('');
    const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId: pending.factorId, code });
    setBusy(false);
    if (e) { setError(e.code === 'mfa_verification_failed' ? t("That code didn't match. Try the newest one.") : e.message); setCode(''); return; }
    setPending(null); setCode('');
    await load();
  };

  const cancel = async () => {
    if (pending) await supabase.auth.mfa.unenroll({ factorId: pending.factorId });
    setPending(null); setCode(''); setError('');
  };

  const turnOff = async () => {
    if (!on) return;
    setBusy(true); setError('');
    const { error: e } = await supabase.auth.mfa.unenroll({ factorId: on.factorId });
    setBusy(false); setConfirmOff(false);
    if (e) { setError(e.message); return; }
    // The session still says "code entered"; a fresh token drops that now that there is no authenticator.
    await supabase.auth.refreshSession();
    await load();
  };

  if (on === undefined) return <Loading />;

  if (on) {
    return (
      <View testID="two-step-on">
        <Text style={{ color: colors.text, fontSize: 15, marginBottom: 8 }}>{t('On: sign-in asks for a code from your authenticator app.')}</Text>
        <ErrorText>{error}</ErrorText>
        {confirmOff
          ? <Button title={t('Yes, turn off two-step sign-in')} kind="danger" onPress={turnOff} disabled={busy} />
          : <Button testID="two-step-off" title={t('Turn off')} kind="plain" icon="lock-open-outline" onPress={() => setConfirmOff(true)} />}
      </View>
    );
  }

  if (pending) {
    return (
      <View testID="two-step-setup">
        <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }}>{Platform.OS === 'web'
          ? t('1. In an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…), scan this code.')
          : t('1. In an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…), scan this code or tap Open in authenticator app.')}</Text>
        <View style={{ alignSelf: 'center', backgroundColor: '#FFFFFF', padding: 10, borderRadius: 12, marginVertical: 12 }}>
          <SvgXml xml={pending.qr} width={180} height={180} accessibilityLabel={t('QR code for your authenticator app')} />
        </View>
        {Platform.OS !== 'web' ? <Button title={t('Open in authenticator app')} kind="plain" icon="open-outline" onPress={() => Linking.openURL(pending.uri).catch(() => setError(t('No authenticator app opened it. Type the key below into one instead.')))} /> : null}
        <Text style={{ color: colors.muted, fontSize: 13, marginTop: 4 }}>{t('Or type this key:')}</Text>
        <Text selectable testID="two-step-secret" style={{ color: colors.text, fontSize: 15, fontWeight: '700', letterSpacing: 1, marginBottom: 12, fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) }}>{pending.secret.replace(/(.{4})/g, '$1 ').trim()}</Text>
        <Text style={{ color: colors.text, fontSize: 15, marginBottom: 4 }}>{t('2. Type the 6-digit code it shows.')}</Text>
        <Field testID="two-step-setup-code" label={t('Code')} value={code} onChangeText={(v) => setCode(cleanCode(v))} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={7} />
        <ErrorText>{error}</ErrorText>
        <Button testID="two-step-confirm" title={t('Turn on')} onPress={confirm} disabled={busy || code.length !== 6} />
        <Button title={t('Cancel')} kind="plain" onPress={cancel} disabled={busy} />
      </View>
    );
  }

  return (
    <View>
      <ErrorText>{error}</ErrorText>
      <Button testID="two-step-start" title={t('Turn on two-step sign-in')} kind="plain" icon="shield-checkmark-outline" onPress={start} disabled={busy} />
    </View>
  );
}
