/**
 * A flight ADS-B showed somewhere else (Morgan, 17 Dec): the server deleted
 * it, so instead of the reveal there's a blank page with a red X and the
 * reason. Only adsb_rejections is read: no map, no route.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Loading, P, Screen } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import { fmtDate } from '../../lib/time';
import { colors, space } from '../../theme';

interface Rejection { registration: string; reason: string; started_at: string | null }

export default function Rejected() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [r, setR] = useState<Rejection | null | undefined>(undefined);
  useEffect(() => {
    supabase.from('adsb_rejections').select('registration, reason, started_at').eq('flight_id', id).maybeSingle()
      .then(({ data }) => setR((data as Rejection | null) ?? null), () => setR(null));
  }, [id]);
  const done = async () => {
    await supabase.from('adsb_rejections').delete().eq('flight_id', id);
    router.replace('/flights');
  };
  if (r === undefined) return <Screen><Loading /></Screen>;
  return (
    <Screen>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md }}>
        <Ionicons name="close-circle" size={96} color={colors.danger} accessibilityLabel="Not verified" />
        <Text testID="rejected-title" style={{ fontSize: 22, fontWeight: '800', color: colors.text, textAlign: 'center' }}>Flight deleted</Text>
        {r ? (
          <>
            <P center>{r.reason}</P>
            <P center muted>
              ADS-B showed {r.registration}{r.started_at ? ` on ${fmtDate(r.started_at)}` : ''} flying somewhere else, so this upload was removed. If the registration was mistyped, upload the file again with the right one.
            </P>
          </>
        ) : <P center muted>This flight was removed.</P>}
        <View style={{ alignSelf: 'stretch', gap: space.sm, marginTop: space.md }}>
          <Button testID="rejected-upload" title="Upload again" icon="cloud-upload-outline" onPress={() => router.replace('/flights')} />
          <Button testID="rejected-ok" title="OK" kind="plain" onPress={done} />
        </View>
      </View>
    </Screen>
  );
}
