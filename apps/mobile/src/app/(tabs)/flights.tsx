import { AIRCRAFT_CLASSES, gameConfig, trackContentType, type AircraftClass } from '@airspace/core';
import * as DocumentPicker from 'expo-document-picker';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { colors } from '../../brand';
import { Button, Card, ErrorText, Field, H, P, Screen, Segmented } from '../../components/ui';
import { useSession } from '../../lib/session';
import { supabase } from '../../lib/supabase';
import { heldReason } from '../../lib/held';
import { fmtDate } from '../../lib/time';

interface Flight {
  id: string; status: string; created_at: string; started_at: string | null; hex_count: number | null; new_hex_count: number | null;
  new_airport_count: number | null; aircraft_class: string | null; class_bumped: boolean; rejection_message: string | null; registration: string | null; flags: string[] | null; hold_cleared_by: string | null; held_reviewed_at: string | null; held_review_note: string | null;
}

const STATUS: Record<string, { label: string; color: string }> = {
  queued: { label: 'Waiting', color: colors.muted },
  processing: { label: 'Processing', color: colors.muted },
  scored: { label: 'Scored', color: colors.ok },
  flagged: { label: 'Personal map only: held for review', color: colors.warn },
  rejected: { label: 'Not scored', color: colors.danger },
  duplicate: { label: 'Already uploaded', color: colors.muted },
};

interface CrewFlight { id: string; status: string; started_at: string | null; hex_count: number | null; aircraft_class: string | null; uploader_name: string }
type Row = (Flight & { kind: 'mine' }) | (CrewFlight & { kind: 'crew' });

const classLabel = (c: string | null) => (c ? gameConfig.aircraftClasses[c as AircraftClass]?.label ?? c : '');

export default function Flights() {
  const { session } = useSession();
  const [flights, setFlights] = useState<Row[]>([]);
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
  const polls = useRef(0);

  useEffect(() => {
    if (!waitingFor) return;
    polls.current = 0;
    const timer = setInterval(async () => {
      const { data } = await supabase.from('flights').select('status').eq('id', waitingFor).maybeSingle();
      const status = (data as { status: string } | null)?.status;
      if (status === 'scored' || status === 'flagged') {
        setWaitingFor(null); setNote('');
        router.push(`/flight/${waitingFor}`);
      } else if (!status || ['rejected', 'duplicate', 'error'].includes(status) || ++polls.current > 90) {
        setWaitingFor(null); setNote('');
        load();
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [waitingFor]);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('flights')
      .select('id,status,created_at,started_at,hex_count,new_hex_count,new_airport_count,aircraft_class,class_bumped,rejection_message,registration,flags,hold_cleared_by,held_reviewed_at,held_review_note')
      .order('created_at', { ascending: false }).limit(100);
    if (e) { setError(e.message); return; }
    const [crew, onMine] = await Promise.all([supabase.rpc('my_crew_flights'), supabase.rpc('my_flight_crew')]);
    const rows: Row[] = [
      ...(data as Flight[]).map((f) => ({ ...f, kind: 'mine' as const })),
      ...((crew.data ?? []) as CrewFlight[]).map((f) => ({ ...f, kind: 'crew' as const })),
    ].sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''));
    setFlights(rows);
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
    router.push(`/flight/${data as string}`);
  };
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const upload = async () => {
    setError(''); setNote('');
    const pick = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
    if (pick.canceled || !pick.assets[0]) return;
    const asset = pick.assets[0];
    setBusy(true);
    try {
      const bytes = asset.file ? await asset.file.arrayBuffer() : await (await fetch(asset.uri)).arrayBuffer();
      const safeName = asset.name.replace(/[^A-Za-z0-9._-]/g, '_');
      const path = `${session!.user.id}/${Date.now()}-${safeName}`;
      const up = await supabase.storage.from('tracks').upload(path, bytes, { contentType: trackContentType(asset.name) });
      if (up.error) throw up.error;
      const { data: flightId, error: e } = await supabase.rpc('submit_flight', { p_file_path: path, p_registration: registration.trim() || null, p_class: cls });
      if (e) throw e;
      setNote('Uploaded. Scoring takes a moment; your flight will open when it is ready.');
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
        ListHeaderComponent={
          <>
          <Card>
            <H>Upload a flight</H>
            <P muted>After you land, export the track (GPX or KML) from your app or device and upload it here.</P>
            <Field label="Registration (optional, kept private)" value={registration} onChangeText={setRegistration} autoCapitalize="characters" placeholder="C-GABC" />
            <Text style={{ fontSize: 13, color: colors.muted }}>Aircraft class</Text>
            <Segmented value={cls} onChange={setCls} options={AIRCRAFT_CLASSES.map((c) => ({ value: c, label: gameConfig.aircraftClasses[c].label }))} />
            <Button testID="upload" title={busy ? 'Uploading…' : 'Choose track file'} onPress={upload} disabled={busy} />
            <ErrorText>{error}</ErrorText>
            {note ? <P muted>{note}</P> : null}
          </Card>
          <Card>
            <H>Flew with someone?</H>
            <P muted>If another pilot uploaded the flight, ask them for its crew code and enter it here. You both get the hexes, stamps and points.</P>
            <Field label="Crew code" value={joinCode} onChangeText={setJoinCode} autoCapitalize="characters" placeholder="ABC234" />
            <Button testID="join-crew" title="Join flight" kind="plain" onPress={join} disabled={joinCode.trim().length < 6} />
          </Card>
          </>
        }
        ListEmptyComponent={<Card><P muted>No flights yet.</P></Card>}
        renderItem={({ item: f }) => {
          const st = STATUS[f.status] ?? { label: f.status, color: colors.muted };
          if (f.kind === 'crew') {
            return (
              <Card>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontWeight: '600', color: colors.text }}>{fmtDate(f.started_at)}</Text>
                  <Text style={{ color: st.color }}>{st.label}</Text>
                </View>
                <P muted>Crew on {f.uploader_name}'s flight · {f.hex_count} hexes · {classLabel(f.aircraft_class)}</P>
                <Button title="Watch flight" kind="plain" onPress={() => router.push(`/flight/${f.id}`)} />
                <Button title="Leave this flight" kind="danger" onPress={() => removeCrew(f.id)} />
              </Card>
            );
          }
          return (
            <Card>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '600', color: colors.text }}>{fmtDate(f.started_at ?? f.created_at)}</Text>
                <Text testID="flight-status" style={{ color: st.color }}>{st.label}</Text>
              </View>
              {f.status === 'scored' || f.status === 'flagged' ? (
                <P muted>
                  {f.hex_count} hexes, {f.new_hex_count} new · {f.new_airport_count ?? 0} new airports · {classLabel(f.aircraft_class)}{f.class_bumped ? ' (moved up from your choice by the track or register)' : ''}
                </P>
              ) : null}
              {f.rejection_message ? <P muted>{f.rejection_message}</P> : null}
              {f.status === 'flagged' ? <P muted>{f.held_reviewed_at ? 'Reviewed: it stays on your personal map only.' : heldReason(f.flags)}{f.held_review_note ? ` Reviewer's note: ${f.held_review_note}` : ''}</P> : null}
              {f.hold_cleared_by ? <P muted>{f.hold_cleared_by === 'adsb' ? 'It looked computer-made, but the ADS-B check confirmed it, so it counts.' : `A reviewer confirmed it, so it counts.${f.held_review_note ? ` Note: ${f.held_review_note}` : ''}`}</P> : null}
              {f.status === 'scored' || f.status === 'flagged' ? (
                <Button testID="watch-flight" title="Watch flight" kind="plain" onPress={() => router.push(`/flight/${f.id}`)} />
              ) : null}
              {(f.status === 'scored' || f.status === 'flagged') && crewOf[f.id] ? (
                <View>
                  <P muted>Crew: {crewOf[f.id]}</P>
                  <Button title="Remove crew" kind="plain" onPress={() => removeCrew(f.id)} />
                </View>
              ) : null}
              {(f.status === 'scored' || f.status === 'flagged') && !crewOf[f.id] ? (
                codes[f.id] ? (
                  <View style={{ marginTop: 8 }}>
                    <Text testID="crew-code" selectable style={{ fontSize: 28, fontWeight: '700', letterSpacing: 4, color: colors.text, textAlign: 'center' }}>{codes[f.id]}</Text>
                    <P muted>Give this code to the other pilot. They enter it under Flights, "Flew with someone?". It works once, for 7 days.</P>
                  </View>
                ) : (
                  <Button testID="add-crew" title="Add crew" kind="plain" onPress={() => addCrew(f.id)} />
                )
              ) : null}
              <Button title="Delete" kind="danger" onPress={() => remove(f.id)} />
            </Card>
          );
        }}
      />
    </Screen>
  );
}
