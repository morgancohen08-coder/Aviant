/**
 * First-run welcome, shown once per account: the "game only" notice,
 * how to play without touching the phone in flight, and what stays private.
 */
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { APP_NAME } from '../brand';
import { Button, Card, ErrorText, H, P, Screen } from '../components/ui';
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
      <ScrollView contentContainerStyle={{ paddingVertical: 32 }}>
        <Card>
          <H>Welcome to {APP_NAME}</H>
          <P>Fly, upload your track after landing, and watch your map fill in.</P>
        </Card>
        <Card>
          <H>A game only</H>
          <P>{APP_NAME} is not for navigation or flight planning, and it is not an official logbook. Fly exactly as you would anyway.</P>
          <P muted>The game never rewards speed, altitude, low flying or long days, and there are no timers to chase.</P>
        </Card>
        <Card>
          <H>Nothing to do in the cockpit</H>
          <P>Record with the app or device you already use. After you land, export the GPX or KML file and upload it here.</P>
        </Card>
        <Card>
          <H>Private by default</H>
          <P>Only you see your tracks and your aircraft registration. You appear on the boards only if you turn that on in Profile, and then others see your display name and hexes, not your route.</P>
        </Card>
        <Card>
          <ErrorText>{error}</ErrorText>
          <Button testID="welcome-accept" title="I understand. Let's go" onPress={accept} disabled={busy} />
        </Card>
      </ScrollView>
    </Screen>
  );
}
