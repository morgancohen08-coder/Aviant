/**
 * Settings › Notifications: push on this device, and which kinds (messages,
 * follow requests). Hidden where push isn't available (the native app until it
 * has push, browsers without it).
 */
import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { disablePush, enablePush, pushState, type PushState } from '../lib/push';
import { supabase } from '../lib/supabase';
import { colors, space } from '../theme';
import { Card, ErrorText, P, Section } from './ui';
import { t } from '../lib/i18n';

function Row({ label, value, onChange, testID, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; testID?: string; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.md, opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>{label}</Text>
      <Switch testID={testID} accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled} />
    </View>
  );
}

export default function PushSettings() {
  const [state, setState] = useState<PushState | null>(null);
  const [prefs, setPrefs] = useState<{ push_messages: boolean; push_follow_requests: boolean; push_post_activity: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    pushState().then((s) => live && setState(s), () => live && setState('unsupported'));
    supabase.from('profiles').select('push_messages, push_follow_requests, push_post_activity').single().then(({ data }) => { if (live && data) setPrefs(data); });
    return () => { live = false; };
  }, []);
  if (!state || state === 'unsupported') return null;

  const toggleDevice = async (on: boolean) => {
    setBusy(true); setError('');
    try {
      if (on) setState(await enablePush());
      else { await disablePush(); setState('off'); }
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const setPref = async (key: 'push_messages' | 'push_follow_requests' | 'push_post_activity', v: boolean) => {
    if (!prefs) return;
    setPrefs({ ...prefs, [key]: v });
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles').update({ [key]: v }).eq('id', u.user!.id);
    if (e) { setError(e.message); setPrefs(prefs); }
  };

  return (
    <Section title={t('Notifications')}>
      <Card testID="push-settings">
        {state === 'install-first' ? (
          <P muted>{t('Add Aviant to your Home Screen to turn on notifications: Share, then Add to Home Screen.')}</P>
        ) : state === 'denied' ? (
          <P muted>{t('Notifications are off for Aviant in your phone’s Settings.')}</P>
        ) : (
          <>
            <Row testID="push-device" label={t('Notifications on this device')} value={state === 'on'} onChange={toggleDevice} disabled={busy} />
            {state === 'on' && prefs ? (
              <>
                <Row testID="push-messages" label={t('Messages')} value={prefs.push_messages} onChange={(v) => setPref('push_messages', v)} />
                <Row testID="push-follow-requests" label={t('Follow requests')} value={prefs.push_follow_requests} onChange={(v) => setPref('push_follow_requests', v)} />
                <Row testID="push-post-activity" label={t('Likes and comments')} value={prefs.push_post_activity} onChange={(v) => setPref('push_post_activity', v)} />
              </>
            ) : null}
          </>
        )}
        <ErrorText>{error}</ErrorText>
      </Card>
    </Section>
  );
}
