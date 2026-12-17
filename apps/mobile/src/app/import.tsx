/**
 * "Send To Aviant": a track file arrives from ForeFlight (Track Logs > Send
 * To > Open KML in… > Aviant), Files, Mail or the share sheet. Confirm the
 * optional registration and class, then it uploads and the reveal opens.
 */
import { AIRCRAFT_CLASSES, gameConfig, type AircraftClass } from '@airspace/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Button, Card, Column, ErrorText, Field, H, Icon, Loading, P, Screen, Segmented } from '../components/ui';
import { readFileBytes, useSharedFileUri } from '../lib/incoming';
import { useSession } from '../lib/session';
import { uploadTrack } from '../lib/upload';
import { colors, type } from '../theme';
import { t } from '../lib/i18n';

export default function Import() {
  const { session } = useSession();
  const params = useLocalSearchParams<{ uri?: string; shared?: string }>();
  const shared = useSharedFileUri();
  const uri = params.uri ? decodeURIComponent(params.uri) : shared.uri;
  const [registration, setRegistration] = useState('');
  const [cls, setCls] = useState<AircraftClass>('trainer');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = uri ? decodeURIComponent(uri.split('/').pop()?.split('?')[0] ?? 'track') : '';

  const add = async () => {
    if (!uri || !session) return;
    setBusy(true); setError('');
    try {
      const bytes = await readFileBytes(uri);
      const id = await uploadTrack(session.user.id, bytes, name, registration, cls);
      router.replace({ pathname: '/flights', params: { waitFor: id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  if (params.shared && shared.resolving) return <Screen><Loading /></Screen>;
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingVertical: 24 }}>
        <Column>
          <View style={{ alignItems: 'center', marginBottom: 8 }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="airplane" size={36} color={colors.accentText} />
            </View>
            <Text style={[type.title, { color: colors.text, marginTop: 12 }]}>{uri ? t('Add this flight') : t('No file received')}</Text>
          </View>
          {uri ? (
            <Card>
              <H>{name}</H>
              <Field label={t('Registration (optional)')} value={registration} onChangeText={setRegistration} autoCapitalize="characters" placeholder="C-GABC" />
              <Text style={{ fontSize: 13, color: colors.muted, fontWeight: '600' }}>{t('Aircraft class')}</Text>
              <Segmented value={cls} onChange={setCls} options={AIRCRAFT_CLASSES.map((c) => ({ value: c, label: t(gameConfig.aircraftClasses[c].label) }))} />
              <ErrorText>{error}</ErrorText>
              <Button testID="import-add" title={busy ? t('Uploading…') : t('Add flight')} icon="cloud-upload" onPress={add} disabled={busy} />
              <Button title={t('Cancel')} kind="plain" onPress={() => router.replace('/')} />
            </Card>
          ) : (
            <Card>
              <P>{t('Nothing arrived. In ForeFlight open Track Logs, pick the flight, tap Send To, then Open KML in… and choose this app.')}</P>
              <Button title={t('How to get your flights in')} kind="plain" onPress={() => router.replace('/get-flights-in')} />
            </Card>
          )}
        </Column>
      </ScrollView>
    </Screen>
  );
}
