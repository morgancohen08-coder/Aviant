/**
 * Asks once, on the Feed, whether to turn on notifications for messages and
 * follow requests. Shows only where push works and the pilot hasn't answered
 * (on an iPhone: once Aviant is on the Home Screen). Native shows nothing until
 * the store app has push (lib/push.ts).
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { dismissPrompt, enablePush, promptDismissed, pushState } from '../lib/push';
import { space } from '../theme';
import { Button, Card, ErrorText, H } from './ui';
import { t } from '../lib/i18n';

export default function PushPrompt() {
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (promptDismissed()) return;
    let live = true;
    pushState().then((s) => { if (live) setShow(s === 'off'); }, () => {});
    return () => { live = false; };
  }, []);
  if (!show) return null;
  return (
    <Card testID="push-prompt">
      <H>{t('Get notified about messages and follow requests?')}</H>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <Button testID="push-later" kind="plain" title={t('Not now')} onPress={() => { dismissPrompt(); setShow(false); }} />
        </View>
        <View style={{ flex: 1 }}>
          <Button testID="push-on" icon="notifications-outline" title={t('Turn on')} onPress={async () => {
            try {
              await enablePush();
              dismissPrompt();
              setShow(false);
            } catch (e) { setError((e as Error).message); }
          }} />
        </View>
      </View>
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}
