/**
 * Followers and requests: approve or decline pilots who asked to follow a
 * private account, and remove a follower (they aren't told).
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import PilotRowView, { Pill } from '../components/PilotRowView';
import { Card, Column, ErrorText, Loading, P, Screen, Section, TopBar } from '../components/ui';
import { answerRequest, followers, followRequests, removeFollower, type PilotRow } from '../lib/social';
import { space } from '../theme';
import { t } from '../lib/i18n';

export default function Followers() {
  const [requests, setRequests] = useState<PilotRow[] | null>(null);
  const [list, setList] = useState<(PilotRow & { follows_back: boolean })[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { const [r, f] = await Promise.all([followRequests(), followers()]); setRequests(r); setList(f); setError(''); } catch (e) { setError((e as Error).message); setRequests((x) => x ?? []); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { setError((e as Error).message); } load(); };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feed'));
  return (
    <Screen>
      <TopBar title={t('Followers')} onBack={back} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          {!requests ? <Loading /> : (
            <>
              <Section title={t('Requests ({n})', { n: requests.length })}>
                <Card testID="follow-requests">
                  {requests.length ? requests.map((r) => (
                    <PilotRowView key={r.seed} testID="follow-request" seed={r.seed} name={r.display_name} emblem={r.emblem}>
                      <Pill testID="approve-request" primary title={t('Approve')} onPress={() => act(() => answerRequest(r.seed, true))} />
                      <Pill testID="decline-request" title={t('Decline')} onPress={() => act(() => answerRequest(r.seed, false))} />
                    </PilotRowView>
                  )) : <P muted>{t('No requests.')}</P>}
                </Card>
              </Section>
              <Section title={t('Followers ({n})', { n: list.length })}>
                <Card testID="followers">
                  {list.length ? list.map((f) => (
                    <PilotRowView key={f.seed} seed={f.seed} name={f.display_name} emblem={f.emblem} sub={f.follows_back ? t('You follow each other') : undefined}>
                      <Pill title={t('Remove')} onPress={() => act(() => removeFollower(f.seed))} />
                    </PilotRowView>
                  )) : <P muted>{t('No followers yet.')}</P>}
                </Card>
              </Section>
              <View style={{ marginHorizontal: space.lg }}><ErrorText>{error}</ErrorText></View>
            </>
          )}
        </Column>
      </ScrollView>
    </Screen>
  );
}
