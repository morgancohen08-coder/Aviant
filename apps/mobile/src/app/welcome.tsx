/**
 * First-run welcome, shown once per account: the "game only" notice,
 * how to play without touching the phone in flight, what stays private, and
 * the pilot's setup: display name (a random aviation name to start, e.g.
 * SteadyAileron7283), home airport (required) and the public settings (off by
 * default). All changeable later: the name on Profile, the rest in Settings.
 */
import { randomPilotName } from '@airspace/core';
import { useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import SkyBackdrop from '../components/SkyBackdrop';
import { colors, type } from '../theme';
import { APP_NAME } from '../brand';
import { Button, Card, Column, ErrorText, Field, H, Icon, P, Screen } from '../components/ui';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { syncHomeSpot } from '../lib/daylight';

export default function Welcome() {
  const { markOnboarded } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState(() => randomPilotName());
  const [home, setHome] = useState('');
  const [optIn, setOptIn] = useState(false);
  const [findable, setFindable] = useState(false);

  const accept = async () => {
    setBusy(true); setError('');
    const fail = (m: string) => { setError(m); setBusy(false); };
    try {
      if (name.trim().length < 2) return fail('Display names need at least 2 characters.');
      const ident = home.trim().toUpperCase();
      if (!ident) return fail('Add your home airport.');
      const { data: airport } = await supabase.from('airports').select('ident').eq('ident', ident).maybeSingle();
      if (!airport) return fail(`We couldn't find ${ident}. Check the code.`);
      const { data: u } = await supabase.auth.getUser();
      const patch = { competitive_opt_in: optIn, discoverable: findable, home_airport: ident, display_name: name.trim() };
      const { error: e } = await supabase.from('profiles').update(patch).eq('id', u.user!.id);
      if (e) return fail(e.message);
      syncHomeSpot();
      await markOnboarded();
    } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
  };
  const toggle = (label: string, value: boolean, set: (v: boolean) => void, testID: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginVertical: 8 }}>
      <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>{label}</Text>
      <Switch testID={testID} accessibilityLabel={label} value={value} onValueChange={set} />
    </View>
  );

  return (
    <Screen>
      <SkyBackdrop />
      <ScrollView contentContainerStyle={{ paddingVertical: 32 }}>
        <Column>
        <View style={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 4 }}>
          <Text style={[type.hero, { color: '#FFFFFF' }]}>Welcome to {APP_NAME}</Text>
          <Text style={{ color: '#FFFFFFDD', fontSize: 17, marginTop: 6 }}>Fly, upload your track after landing, and watch your map fill in.</Text>
        </View>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="shield-checkmark" color={colors.accent} /><H>A game only</H></View>
          <P>{APP_NAME} is not for navigation or flight planning, and it is not an official logbook. Fly exactly as you would anyway.</P>
          <P muted>The game never rewards speed, altitude, low flying or long days, and there are no timers to chase.</P>
        </Card>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="phone-portrait" color={colors.accent} /><H>Nothing to do in the cockpit</H></View>
          <P>Record with the app or device you already use. After you land, send the track from ForeFlight (Send To › Open KML in…) or upload a GPX or KML file.</P>
        </Card>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="lock-closed" color={colors.accent} /><H>Private by default</H></View>
          <P>Only you see your tracks and your aircraft registration. You appear on the boards only if you turn that on below, and then others see your display name and hexes, not your route.</P>
        </Card>
        <Card testID="welcome-setup">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="person-circle" color={colors.accent} /><H>Your pilot profile</H></View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Field testID="welcome-name" label="Display name" value={name} onChangeText={setName} maxLength={40} autoComplete="off" autoCorrect={false} />
            </View>
            <Pressable testID="welcome-random-name" accessibilityRole="button" accessibilityLabel="Make up a name for me" onPress={() => setName(randomPilotName())}
              style={{ marginBottom: 16, width: 48, height: 48, borderRadius: 14, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="dice" color={colors.accent} />
            </Pressable>
          </View>
          <Field testID="welcome-home" label="Home airport (e.g. CYBW)" value={home} onChangeText={setHome} autoCapitalize="characters" autoCorrect={false} maxLength={8} />
          {toggle('Show me on the competitive map and boards', optIn, setOptIn, 'welcome-opt-in')}
          {toggle('Let other pilots find my profile', findable, setFindable, 'welcome-findable')}
          <P muted>You can change all of these later: your name on Profile, the rest in Settings.</P>
        </Card>
        <Card>
          <ErrorText>{error}</ErrorText>
          <Button testID="welcome-accept" title="I understand. Let's go" icon="arrow-forward" onPress={accept} disabled={busy || !home.trim() || name.trim().length < 2} />
        </Card>
        </Column>
      </ScrollView>
    </Screen>
  );
}
