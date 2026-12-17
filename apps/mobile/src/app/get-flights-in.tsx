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
import { t } from '../lib/i18n';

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
            <Text style={[type.hero, { color: colors.text }]}>{t('Get your flights in')}</Text>
          </View>
          <View style={{ paddingHorizontal: space.lg }}>
            <Segmented value={src} onChange={setSrc} options={[
              { value: 'foreflight', label: 'ForeFlight', icon: 'airplane' },
              { value: 'other', label: t('Other apps'), icon: 'apps' },
              { value: 'computer', label: t('From a file'), icon: 'document' },
            ]} />
          </View>
          {src === 'foreflight' ? (
            <Card testID="guide-foreflight">
              <Step n={1} icon="settings" title={t('Once: turn on track logging')}>
                {t('In ForeFlight\'s track log settings, turn track logging on, with automatic start and stop. Without it nothing is recorded. Logging then begins by itself during the take-off run and ends after landing, as long as ForeFlight is open on screen at take-off.')}
              </Step>
              <Step n={2} icon="airplane" title={t('Fly as usual')}>
                {t('Nothing to tap in the air. {app} never notifies you in flight.', { app: APP_NAME })}
              </Step>
              <Step n={3} icon="share" title={t('After landing: Send To › Open KML in…')}>
                {t('Open Track Logs, pick the flight, tap Send To, then Open KML in…, and choose {app}. It opens here, ready to add.', { app: APP_NAME })}
              </Step>
              <Step n={4} icon="sparkles" title={t('Watch your map fill in')}>
                {t('The flight is checked and scored in a few seconds, then the reveal plays: new hexes, takeovers and airport stamps.')}
              </Step>
              {web ? <P muted>{t("On a computer, download the KML or GPX from the ForeFlight website's track logs and use Upload on the Flights tab.")}</P> : null}
            </Card>
          ) : null}
          {src === 'other' ? (
            <Card testID="guide-other">
              <Step n={1} icon="settings" title={t('Before you fly: turn tracking on')}>
                {t('In Garmin Pilot or whichever app you use, turn on track logging (automatic recording if it offers it) before take-off. Without it there is no track to add.')}
              </Step>
              <Step n={2} icon="download" title={t('Export GPX or KML after the flight')}>
                {t('Garmin Pilot, SkyDemon, CloudAhoy, FltPlan Go and most GPS units can export a GPX or KML track.')}
              </Step>
              <Step n={3} icon="share" title={t('Share it to {app}', { app: APP_NAME })}>
                {t('Use the app\'s Share or Open in… button and choose {app}. If it isn\'t listed, save the file and use Upload on the Flights tab.', { app: APP_NAME })}
              </Step>
              <Step n={4} icon="alert-circle" title={t('Not supported yet')}>
                {t('KMZ, CSV and IGC files. The app will say so; send us one and we\'ll add it.')}
              </Step>
            </Card>
          ) : null}
          {src === 'computer' ? (
            <Card testID="guide-file">
              <Step n={1} icon="folder-open" title={t('Have the GPX or KML file handy')} />
              <Step n={2} icon="cloud-upload" title={t('Flights tab › Choose track file')}>
                {t('Add the registration (it stays private) so ADS-B can confirm the flight. Only confirmed flights count for ranked, club and the boards; the rest go on your personal map.')}
              </Step>
            </Card>
          ) : null}
          <View style={{ marginHorizontal: 20 }}>
            <Button title={t('Go to Flights')} icon="airplane" onPress={() => router.replace('/flights')} />
            <Button title={t('Back')} kind="plain" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          </View>
        </Column>
      </ScrollView>
    </Screen>
  );
}
