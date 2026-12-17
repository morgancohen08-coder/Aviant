import { AIRCRAFT_CLASSES, gameConfig, type AircraftClass } from '@airspace/core';
import * as DocumentPicker from 'expo-document-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Modal, Text, View } from 'react-native';
import { colors } from '../../theme';
import { Button, Card, ErrorText, Field, H, Icon, P, Screen, Segmented, Stat, Title } from '../../components/ui';
import { useSession } from '../../lib/session';
import { supabase } from '../../lib/supabase';
import { heldReason } from '../../lib/held';
import { fmtDate } from '../../lib/time';
import { trackErrorText } from '../../lib/trackErrors';
import { uploadTrack } from '../../lib/upload';
import { useMyPilot } from '../../lib/pilot';
import { loadFlightStory } from '../../lib/flightStory';
import ShareStory from '../../components/ShareStory';
import TakeoffLoader from '../../components/TakeoffLoader';
import { avatarKind } from '../../components/Aircraft';
import { N_, t, tMaybe } from '../../lib/i18n';

interface Flight {
  id: string; status: string; created_at: string; started_at: string | null; hex_count: number | null; new_hex_count: number | null;
  new_airport_count: number | null; aircraft_class: string | null; class_bumped: boolean; rejection_code: string | null; rejection_message: string | null; registration: string | null; flags: string[] | null; hold_cleared_by: string | null; held_reviewed_at: string | null; held_review_note: string | null;
  /** Latest ADS-B check only (result, never positions: those are discarded after the comparison). */
  adsb_checks?: { result: string }[];
}

const STATUS: Record<string, { label: string; color: string }> = {
  queued: { label: N_('Waiting'), color: colors.muted },
  processing: { label: N_('Processing'), color: colors.muted },
  scored: { label: N_('Scored'), color: colors.ok },
  flagged: { label: N_('Personal map only: held for review'), color: colors.warn },
  rejected: { label: N_('Not scored'), color: colors.danger },
  duplicate: { label: N_('Already uploaded'), color: colors.muted },
};

interface CrewFlight { id: string; status: string; started_at: string | null; hex_count: number | null; aircraft_class: string | null; uploader_name: string }
type Row = (Flight & { kind: 'mine' }) | (CrewFlight & { kind: 'crew' });

const classLabel = (c: string | null) => (c ? tMaybe(gameConfig.aircraftClasses[c as AircraftClass]?.label ?? c) : '');

export default function Flights() {
  const pilot = useMyPilot();
  const { session } = useSession();
  const [flights, setFlights] = useState<Row[]>([]);
  // Flights the server deleted because ADS-B showed the aircraft elsewhere, and whether only verified flights count.
  const [rejections, setRejections] = useState<{ flight_id: string; registration: string; started_at: string | null }[]>([]);
  const [adsbRequired, setAdsbRequired] = useState(false);
  const [crewOf, setCrewOf] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [joinCode, setJoinCode] = useState('');
  const [registration, setRegistration] = useState('');
  const [cls, setCls] = useState<AircraftClass>('trainer');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  // The flight just uploaded: when it finishes scoring, open the reveal.
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  // The take-off screen while uploading and scoring; hidden on request, the flight still opens when ready.
  const [loaderHidden, setLoaderHidden] = useState(false);
  const [cleared, setCleared] = useState<string | null>(null);
  const polls = useRef(0);
  const loaderHiddenRef = useRef(false);
  loaderHiddenRef.current = loaderHidden;
  // Arriving from "Send To Aviant": wait for that flight, then open its reveal.
  const { waitFor } = useLocalSearchParams<{ waitFor?: string }>();
  useEffect(() => {
    if (waitFor) { setNote(t('Uploaded. Scoring takes a moment; your flight will open when it is ready.')); setLoaderHidden(false); setWaitingFor(waitFor); router.setParams({ waitFor: undefined }); }
  }, [waitFor]);

  useEffect(() => {
    if (!waitingFor) return;
    polls.current = 0;
    const timer = setInterval(async () => {
      const { data } = await supabase.from('flights').select('status').eq('id', waitingFor).maybeSingle();
      const status = (data as { status: string } | null)?.status;
      if (status === 'scored' || status === 'flagged') {
        setWaitingFor(null); setNote('');
        // With the take-off screen up, the reveal opens once the aircraft has lifted off.
        if (loaderHiddenRef.current) router.push(`/flight/${waitingFor}?fresh=1`); else setCleared(waitingFor);
      } else if (!status && (await supabase.from('adsb_rejections').select('flight_id').eq('flight_id', waitingFor).maybeSingle()).data) {
        // ADS-B showed the aircraft elsewhere: the server deleted it. Red X page instead of the reveal.
        setWaitingFor(null); setNote(''); setLoaderHidden(true);
        router.push(`/rejected/${waitingFor}`);
      } else if (!status || ['rejected', 'duplicate', 'error'].includes(status) || ++polls.current > 90) {
        setWaitingFor(null); setNote('');
        load();
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [waitingFor]);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('flights')
      .select('id,status,created_at,started_at,hex_count,new_hex_count,new_airport_count,aircraft_class,class_bumped,rejection_code,rejection_message,registration,flags,hold_cleared_by,held_reviewed_at,held_review_note,adsb_checks(result)')
      .order('created_at', { ascending: false }).limit(100)
      .order('checked_at', { referencedTable: 'adsb_checks', ascending: false }).limit(1, { referencedTable: 'adsb_checks' });
    if (e) { setError(e.message); return; }
    const [crew, onMine] = await Promise.all([supabase.rpc('my_crew_flights'), supabase.rpc('my_flight_crew')]);
    const rows: Row[] = [
      ...(data as Flight[]).map((f) => ({ ...f, kind: 'mine' as const })),
      ...((crew.data ?? []) as CrewFlight[]).map((f) => ({ ...f, kind: 'crew' as const })),
    ].sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''));
    setFlights(rows);
    const [rej, req] = await Promise.all([
      supabase.from('adsb_rejections').select('flight_id, registration, started_at').order('created_at', { ascending: false }).limit(20),
      supabase.rpc('adsb_required'),
    ]);
    setRejections((rej.data ?? []) as typeof rejections);
    setAdsbRequired(req.data === true);
    setCrewOf(Object.fromEntries(((onMine.data ?? []) as { flight_id: string; crew_name: string }[]).map((r) => [r.flight_id, r.crew_name])));
  }, []);

  const addCrew = async (id: string) => {
    setError('');
    const { data, error: e } = await supabase.rpc('create_crew_invite', { p_flight: id });
    if (e) setError(e.message); else setCodes((c) => ({ ...c, [id]: data as string }));
  };
  const removeCrew = async (id: string) => {
    setError('');
    const { error: e } = await supabase.rpc('remove_crew', { p_flight: id });
    if (e) setError(e.message); else load();
  };
  const join = async () => {
    setError(''); setNote('');
    const { data, error: e } = await supabase.rpc('accept_crew_invite', { p_code: joinCode });
    if (e) { setError(e.message); return; }
    setJoinCode('');
    await load();
    router.push(`/flight/${data as string}?fresh=1`);
  };
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const upload = async () => {
    setError(''); setNote('');
    const pick = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
    if (pick.canceled || !pick.assets[0]) return;
    const asset = pick.assets[0];
    setBusy(true); setLoaderHidden(false);
    try {
      const bytes = asset.file ? await asset.file.arrayBuffer() : await (await fetch(asset.uri)).arrayBuffer();
      const flightId = await uploadTrack(session!.user.id, bytes, asset.name, registration, cls);
      setNote(t('Uploaded. Scoring takes a moment; your flight will open when it is ready.'));
      setWaitingFor(flightId as string);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    const { error: e } = await supabase.from('flights').delete().eq('id', id);
    if (e) setError(e.message); else load();
  };

  return (
    <Screen>
      <FlatList
        data={flights}
        keyExtractor={(f) => f.id}
        onRefresh={load}
        refreshing={false}
        contentContainerStyle={{ width: '100%', maxWidth: 720, alignSelf: 'center', paddingBottom: 24 }}
        ListHeaderComponent={
          <>
          {rejections.map((r) => (
            <Card key={r.flight_id}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Icon name="close-circle" size={22} color={colors.danger} />
                <Text style={{ flex: 1, color: colors.text, fontWeight: '700' }}>{t('{flight}: deleted, ADS-B didn\'t match {registration}', { flight: r.started_at ? fmtDate(r.started_at) : t('A flight'), registration: r.registration })}</Text>
              </View>
              <Button testID="rejection-why" title={t('Why')} kind="plain" onPress={() => router.push(`/rejected/${r.flight_id}`)} />
            </Card>
          ))}
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 }}>
              <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="cloud-upload" size={24} color={colors.accentText} />
              </View>
              <View style={{ flex: 1 }}>
                <Title>{t('Add a flight')}</Title>
              </View>
            </View>
            <Button title={t('How to send from ForeFlight and other apps')} kind="plain" icon="help-circle" onPress={() => router.push('/get-flights-in')} />
            <Field label={t('Registration (optional)')} value={registration} onChangeText={setRegistration} autoCapitalize="characters" placeholder="C-GABC" />
            <Text style={{ fontSize: 13, color: colors.muted }}>{t('Aircraft class')}</Text>
            <Segmented value={cls} onChange={setCls} options={AIRCRAFT_CLASSES.map((c) => ({ value: c, label: t(gameConfig.aircraftClasses[c].label) }))} />
            <Button testID="upload" title={busy ? t('Uploading…') : t('Choose track file')} icon="document-attach" onPress={upload} disabled={busy} />
            <ErrorText>{error}</ErrorText>
            {note ? <P muted>{note}</P> : null}
          </Card>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="people" color={colors.accent} /><H>{t('Flew with someone?')}</H></View>
            <Field label={t('Crew code')} value={joinCode} onChangeText={setJoinCode} autoCapitalize="characters" placeholder="ABC234" />
            <Button testID="join-crew" title={t('Join flight')} kind="plain" onPress={join} disabled={joinCode.trim().length < 6} />
          </Card>
          </>
        }
        ListEmptyComponent={<Card><P muted>{t('No flights yet.')}</P></Card>}
        renderItem={({ item: f }) => {
          const known = STATUS[f.status];
          const st = known ? { ...known, label: t(known.label) } : { label: f.status, color: colors.muted };
          if (f.kind === 'crew') {
            return (
              <Card>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontWeight: '600', color: colors.text }}>{fmtDate(f.started_at)}</Text>
                  <Text style={{ color: st.color }}>{st.label}</Text>
                </View>
                <P muted>{t('Crew on {name}\'s flight · {n} hexes · {class}', { name: f.uploader_name, n: f.hex_count, class: classLabel(f.aircraft_class) })}</P>
                <Button title={t('Watch flight')} kind="plain" onPress={() => router.push(`/flight/${f.id}`)} />
                {f.status === 'scored' ? <Button title={t('Post with photos')} icon="images-outline" kind="plain" onPress={() => router.push(`/post/new?flight=${f.id}`)} /> : null}
                <Button title={t('Leave this flight')} kind="danger" onPress={() => removeCrew(f.id)} />
              </Card>
            );
          }
          return (
            <Card>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{fmtDate(f.started_at ?? f.created_at)}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
                  <Text testID="flight-status" style={{ color: st.color, fontWeight: '700', flexShrink: 1, textAlign: 'right' }}>{st.label}</Text>
                  {(f.status === 'scored' || f.status === 'flagged') && pilot ? <ShareStory compact testID="flight-share" label={t('Share this flight')} load={() => loadFlightStory(f.id, pilot)} /> : null}
                </View>
              </View>
              {f.status === 'scored' || f.status === 'flagged' ? (
                <>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                    <Stat testID="flight-hexes" value={f.hex_count ?? 0} label={t('hexes')} />
                    <Stat value={f.new_hex_count ?? 0} label={t('new')} tint={colors.accent} />
                    <Stat testID="flight-new-airports" value={f.new_airport_count ?? 0} label={t('new airports')} />
                  </View>
                  <Text style={{ color: colors.muted, fontSize: 13, marginTop: 6 }}>{classLabel(f.aircraft_class)}{f.class_bumped ? t(' (moved up from your choice by the track or register)') : ''}</Text>
                  {f.adsb_checks?.[0]?.result === 'pass'
                    ? <Text testID="adsb-verified" style={{ color: colors.ok, fontSize: 13, fontWeight: '700', marginTop: 4 }}>{t('✓ ADS-B verified')}</Text>
                    : adsbRequired ? <Text testID="adsb-unverified" style={{ color: colors.muted, fontSize: 13, fontWeight: '700', marginTop: 4 }}>{t('Personal map only: not ADS-B verified')}</Text> : null}
                </>
              ) : null}
              {f.rejection_message ? <P muted>{trackErrorText(f.rejection_code, f.rejection_message)}</P> : null}
              {f.status === 'flagged' ? <P muted>{f.held_reviewed_at ? t('Reviewed: it stays on your personal map only.') : heldReason(f.flags)}{f.held_review_note ? t(' Reviewer\'s note: {note}', { note: f.held_review_note }) : ''}</P> : null}
              {f.hold_cleared_by ? <P muted>{f.hold_cleared_by === 'adsb' ? t('It looked computer-made, but the ADS-B check confirmed it, so it counts.') : t('A reviewer confirmed it, so it counts.') + (f.held_review_note ? t(' Note: {note}', { note: f.held_review_note }) : '')}</P> : null}
              {f.status === 'scored' || f.status === 'flagged' ? (
                <Button testID="watch-flight" title={t('Watch flight')} icon="play-circle" kind="plain" onPress={() => router.push(`/flight/${f.id}`)} />
              ) : null}
              {(f.status === 'scored' || f.status === 'flagged') && crewOf[f.id] ? (
                <View>
                  <P muted>{t('Crew: {name}', { name: crewOf[f.id] })}</P>
                  <Button title={t('Remove crew')} kind="plain" onPress={() => removeCrew(f.id)} />
                </View>
              ) : null}
              {(f.status === 'scored' || f.status === 'flagged') && !crewOf[f.id] ? (
                codes[f.id] ? (
                  <View style={{ marginTop: 8 }}>
                    <Text testID="crew-code" selectable style={{ fontSize: 28, fontWeight: '700', letterSpacing: 4, color: colors.text, textAlign: 'center' }}>{codes[f.id]}</Text>
                    <P muted center>{t('Works once, for 7 days.')}</P>
                  </View>
                ) : (
                  <Button testID="add-crew" title={t('Add crew')} icon="person-add" kind="plain" onPress={() => addCrew(f.id)} />
                )
              ) : null}
              <Button title={t('Delete')} icon="trash" kind="danger" onPress={() => remove(f.id)} />
            </Card>
          );
        }}
      />
      <Modal transparent animationType="fade" statusBarTranslucent
        visible={!loaderHidden && (busy || !!waitingFor || !!cleared)} onRequestClose={() => setLoaderHidden(true)}>
        <TakeoffLoader
          phase={cleared ? 'done' : busy ? 'uploading' : 'scoring'}
          kind={pilot ? avatarKind(pilot.emblem) : 'plane'} color={pilot?.emblem.color ?? colors.accent}
          onHide={() => setLoaderHidden(true)}
          onDone={() => { const id = cleared; setCleared(null); if (id) router.push(`/flight/${id}?fresh=1`); }} />
      </Modal>
    </Screen>
  );
}
