/**
 * Settings › Record flights: auto-record on this phone and the aircraft its
 * flights are uploaded with. Hidden where it can't run (the website).
 */
import { AIRCRAFT_CLASSES, gameConfig } from '@airspace/core';
import { useEffect, useState } from 'react';
import { Linking, Switch, Text, View } from 'react-native';
import { autoRecordState, disableAutoRecord, enableAutoRecord, setAutoRecordAircraft, useAutoRecordPrefs, type AutoRecordState } from '../lib/autoRecord';
import { colors, space } from '../theme';
import { Button, Card, ErrorText, Field, P, Section, Segmented } from './ui';

export default function AutoRecordSettings() {
  const prefs = useAutoRecordPrefs();
  const [state, setState] = useState<AutoRecordState | null>(null);
  const [registration, setRegistration] = useState(prefs.registration);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    autoRecordState().then((s) => live && setState(s), () => live && setState('unsupported'));
    return () => { live = false; };
  }, []);
  if (!state || state === 'unsupported') return null;

  const toggle = async (on: boolean) => {
    setBusy(true); setError('');
    try {
      if (on) setState(await enableAutoRecord());
      else { await disableAutoRecord(); setState('off'); }
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  return (
    <Section title="Record flights">
      <Card testID="auto-record-settings">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', opacity: busy ? 0.5 : 1 }}>
          <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>Record my flights automatically</Text>
          <Switch testID="auto-record" accessibilityLabel="Record my flights automatically" value={state === 'on'} onValueChange={toggle} disabled={busy} />
        </View>
        {state === 'denied' ? (
          <>
            <P muted>Set Location to Always for Aviant in your phone’s Settings.</P>
            <Button title="Open phone Settings" kind="plain" icon="settings-outline" onPress={() => Linking.openSettings()} />
          </>
        ) : null}
        {state === 'on' ? (
          <View style={{ marginTop: space.md }}>
            <Field label="Registration" value={registration} onChangeText={setRegistration} onBlur={() => setAutoRecordAircraft(registration.trim(), prefs.cls)} autoCapitalize="characters" placeholder="C-GABC" />
            <Text style={{ fontSize: 13, color: colors.muted, fontWeight: '600' }}>Aircraft class</Text>
            <Segmented value={prefs.cls} onChange={(c) => setAutoRecordAircraft(registration.trim(), c)} options={AIRCRAFT_CLASSES.map((c) => ({ value: c, label: gameConfig.aircraftClasses[c].label }))} />
          </View>
        ) : null}
        <ErrorText>{error}</ErrorText>
      </Card>
    </Section>
  );
}
