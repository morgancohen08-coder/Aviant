/**
 * First-run welcome, shown once per account: the "game only" notice,
 * how to play without touching the phone in flight, and what stays private.
 */
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import SkyBackdrop from '../components/SkyBackdrop';
import { colors, type } from '../theme';
import { APP_NAME } from '../brand';
import { Button, Card, Column, ErrorText, H, Icon, P, Screen } from '../components/ui';
import { useSession } from '../lib/session';

export default function Welcome() {
  const { markOnboarded } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const accept = async () => {
    setBusy(true); setError('');
    try { await markOnboarded(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); }
  };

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
          <P>Only you see your tracks and your aircraft registration. You appear on the boards only if you turn that on in Profile, and then others see your display name and hexes, not your route.</P>
        </Card>
        <Card>
          <ErrorText>{error}</ErrorText>
          <Button testID="welcome-accept" title="I understand. Let's go" icon="arrow-forward" onPress={accept} disabled={busy} />
        </Card>
        </Column>
      </ScrollView>
    </Screen>
  );
}
