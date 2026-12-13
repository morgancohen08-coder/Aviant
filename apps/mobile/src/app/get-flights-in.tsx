/**
 * Helping pilots find their way: how to get a flight from their logging app
 * into Aviant. Nothing to do in the cockpit; everything happens after landing.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { APP_NAME } from '../brand';
import { Button, Card, Column, Icon, P, Screen, Segmented, type IconName } from '../components/ui';
import { colors, space, type } from '../theme';

type Source = 'foreflight' | 'other' | 'computer';

function Step({ n, icon, title, children }: { n: number; icon: IconName; title: string; children?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.accentText, fontWeight: '900', fontSize: 16 }}>{n}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name={icon} size={18} color={colors.accent} />
          <Text style={[type.h, { color: colors.text, flex: 1 }]}>{title}</Text>
        </View>
        {children ? <P muted>{children}</P> : null}
      </View>
    </View>
  );
}

export default function GetFlightsIn() {
  const [src, setSrc] = useState<Source>('foreflight');
  const web = Platform.OS === 'web';
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <Column>
          <View style={{ paddingHorizontal: 20, paddingTop: 28 }}>
            <Text style={[type.hero, { color: colors.text }]}>Get your flights in</Text>
            <P muted>Record the way you already do. After you land, send the track to {APP_NAME}. There's nothing to do in the cockpit.</P>
          </View>
          <View style={{ paddingHorizontal: space.lg }}>
            <Segmented value={src} onChange={setSrc} options={[
              { value: 'foreflight', label: 'ForeFlight', icon: 'airplane' },
              { value: 'other', label: 'Other apps', icon: 'apps' },
              { value: 'computer', label: 'From a file', icon: 'document' },
            ]} />
          </View>
          {src === 'foreflight' ? (
            <Card testID="guide-foreflight">
              <Step n={1} icon="settings" title="Once: let ForeFlight record by itself">
                In ForeFlight's track log settings, turn on automatic start and stop. Logging then begins by itself during the take-off run and ends after landing, as long as ForeFlight is open on screen at take-off.
              </Step>
              <Step n={2} icon="airplane" title="Fly as usual">
                Nothing to tap in the air. {APP_NAME} never notifies you in flight.
              </Step>
              <Step n={3} icon="share" title="After landing: Send To › Open KML in…">
                Open Track Logs, pick the flight, tap Send To, then Open KML in…, and choose {APP_NAME}. It opens here, ready to add.
              </Step>
              <Step n={4} icon="sparkles" title="Watch your map fill in">
                The flight is checked and scored in a few seconds, then the reveal plays: new hexes, takeovers and airport stamps.
              </Step>
              {web ? <P muted>On a computer, download the KML or GPX from the ForeFlight website's track logs and use Upload on the Flights tab.</P> : null}
            </Card>
          ) : null}
          {src === 'other' ? (
            <Card testID="guide-other">
              <Step n={1} icon="download" title="Export GPX or KML after the flight">
                Garmin Pilot, SkyDemon, CloudAhoy, FltPlan Go and most GPS units can export a GPX or KML track.
              </Step>
              <Step n={2} icon="share" title={'Share it to ' + APP_NAME}>
                Use the app's Share or Open in… button and choose {APP_NAME}. If it isn't listed, save the file and use Upload on the Flights tab.
              </Step>
              <Step n={3} icon="alert-circle" title="Not supported yet">
                KMZ, CSV and IGC files. The app will say so; send us one and we'll add it.
              </Step>
            </Card>
          ) : null}
          {src === 'computer' ? (
            <Card testID="guide-file">
              <Step n={1} icon="folder-open" title="Have the GPX or KML file handy" />
              <Step n={2} icon="cloud-upload" title="Flights tab › Choose track file">
                Add the registration if you like (it stays private) so the ADS-B check can confirm the flight.
              </Step>
            </Card>
          ) : null}
          <Card>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
              <Icon name="lock-closed" color={colors.accent} />
              <View style={{ flex: 1 }}>
                <P muted>Your track and registration are private. Others only ever see hexes and your display name, and only if you join the ranked map. {APP_NAME} is a game: not for navigation and not a logbook.</P>
              </View>
            </View>
          </Card>
          <View style={{ marginHorizontal: 20 }}>
            <Button title="Go to Flights" icon="airplane" onPress={() => router.replace('/flights')} />
            <Button title="Back" kind="plain" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          </View>
        </Column>
      </ScrollView>
    </Screen>
  );
}
