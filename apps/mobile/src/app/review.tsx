/**
 * Review held flights (reviewers only; added by the operator with
 * `npm run reviewer -- add <email>`). One flight at a time: its airborne path,
 * why it was held, and two choices. Clear: it scores like any other flight.
 * Keep held: it stays on the pilot's personal map only.
 *
 * Reviewers see the path and the pilot's display name, never the registration.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { colors } from '../brand';
import HexMap from '../components/HexMap';
import { Button, Card, ErrorText, Field, H, Loading, P, Screen } from '../components/ui';
import { heldWhy } from '../lib/held';
import { hexGeoJSON, routeBounds } from '../lib/hexes';
import { supabase } from '../lib/supabase';
import { fmtDate } from '../lib/time';
import { t, tn } from '../lib/i18n';

interface Held {
  flight_id: string; pilot_name: string; uploaded_at: string; started_at: string | null;
  airborne_km: number | null; airborne_sec: number | null; hex_count: number | null; flags: string[];
  path: { coordinates: [number, number][][] } | null;
}

const empty = hexGeoJSON([]);

export default function Review() {
  const [queue, setQueue] = useState<Held[] | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('review_queue');
    if (e) setError(e.message); else setQueue(data as Held[]);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const f = queue?.[0];
  const overlay = useMemo(() => {
    const lines = f?.path?.coordinates ?? [];
    return { route: lines, fitTo: routeBounds(lines) };
  }, [f]);

  const decide = async (decision: 'clear' | 'keep') => {
    if (!f) return;
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('review_held_flight', { p_flight: f.flight_id, p_decision: decision, p_note: note.trim() || null });
    setBusy(false);
    if (e) { setError(e.message); return; }
    setNote('');
    await load();
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace('/profile'));
  if (!queue) return <Screen>{error ? <View style={{ padding: 16 }}><ErrorText>{error}</ErrorText><Button title={t('Back')} kind="plain" onPress={close} /></View> : <Loading />}</Screen>;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.line }}>
        <Text testID="review-count" style={{ fontSize: 17, fontWeight: '600', color: colors.text }}>{queue.length === 0 ? t('Nothing held') : `${queue.length} held ${queue.length === 1 ? 'flight' : 'flights'}`}</Text>
        <Button title={t('Close')} kind="plain" onPress={close} />
      </View>
      {f ? (
        <>
          <View style={{ height: 300 }}>
            <HexMap key={f.flight_id} hexes={empty} overlay={overlay} />
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
            <Card>
              <H>{f.pilot_name} · {fmtDate(f.started_at)}</H>
              <P muted>{f.airborne_km ? `${Math.round(f.airborne_km)} km` : ''}{f.airborne_sec ? t(' · {n} min airborne', { n: Math.round(f.airborne_sec / 60) }) : ''}{f.hex_count ? ' · ' + tn(f.hex_count, '{n} hex', '{n} hexes') : ''}{t(' · uploaded {date}', { date: fmtDate(f.uploaded_at) })}</P>
              <P>{heldWhy(f.flags)}</P>
              <P muted>{t("Clear it if it's a real flight (for example the pilot sent a logbook entry or the original recording). Otherwise keep it held: it stays on their personal map only.")}</P>
              <Field label={t('Note to the pilot (optional)')} value={note} onChangeText={setNote} />
              <ErrorText>{error}</ErrorText>
              <Button testID="review-clear" title={t('Clear: it counts')} onPress={() => decide('clear')} disabled={busy} />
              <Button testID="review-keep" title={t('Keep held')} kind="plain" onPress={() => decide('keep')} disabled={busy} />
            </Card>
          </ScrollView>
        </>
      ) : (
        <Card><P muted>{t('No flights are waiting. Held flights clear by themselves when they pass the ADS-B check.')}</P></Card>
      )}
    </Screen>
  );
}
