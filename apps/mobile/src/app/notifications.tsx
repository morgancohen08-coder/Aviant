/**
 * Notifications: follow requests (approve or decline right here), approved
 * requests, new followers (follow back), messages, and likes and comments on
 * your posts, newest first. Opening this screen reads everything but messages,
 * which read when you open the conversation. Pushes are opt-in (Settings).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { emblemOrDefault } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import Emblem from '../components/Emblem';
import { Pill } from '../components/PilotRowView';
import { Card, Column, ErrorText, Loading, P, Screen, TopBar } from '../components/ui';
import { refreshBell } from '../lib/notifications';
import { ago } from '../lib/posts';
import { answerRequest, follow, notifications, readNotifications, type Notification } from '../lib/social';
import { colors, radius, space } from '../theme';
import { t } from '../lib/i18n';

export default function Notifications() {
  const [list, setList] = useState<Notification[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [done, setDone] = useState<Record<number, string>>({});
  const load = useCallback(async () => {
    try {
      const n = await notifications();
      setList(n); setError('');
      // Shown as new this once, then read.
      if (n.some((x) => !x.read && x.kind !== 'message')) await readNotifications();
      refreshBell();
    } catch (e) { setError((e as Error).message); setList((x) => x ?? []); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const act = async (id: number, fn: () => Promise<unknown>, note: string) => {
    try { await fn(); setDone((d) => ({ ...d, [id]: note })); refreshBell(); } catch (e) { setError((e as Error).message); }
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feed'));

  const open = (n: Notification) => router.push(n.kind === 'message' ? `/messages/${n.conversation ?? n.seed}`
    : n.kind === 'post_like' && n.post ? `/post/${n.post}`
    : n.kind === 'post_comment' && n.post ? `/post/${n.post}?comment=1`
    : `/pilot/${n.seed}`);
  const text = (n: Notification) => n.kind === 'follow_request' ? t('asked to follow you.')
    : n.kind === 'post_like' ? t('liked your post.')
    : n.kind === 'post_comment' ? (n.preview ? t('commented: {text}', { text: n.preview }) : t('commented on your post.'))
    : n.kind === 'follow_accepted' ? t('approved your follow request.')
    : n.kind === 'new_follower' ? t('started following you.')
    : n.preview ?? t('sent you a message.');

  return (
    <Screen>
      <TopBar title={t('Notifications')} onBack={back} />
      {!list ? <Loading /> : (
        <FlatList
          testID="notifications"
          data={list}
          keyExtractor={(n) => String(n.id)}
          contentContainerStyle={{ paddingBottom: space.xl }}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListHeaderComponent={error ? <Column><View style={{ marginHorizontal: space.lg }}><ErrorText>{error}</ErrorText></View></Column> : undefined}
          ListEmptyComponent={<Column><Card testID="notifications-empty"><P muted>{t('No notifications yet.')}</P></Card></Column>}
          renderItem={({ item: n }) => {
            const unread = !n.read;
            return (
              <Column>
                <View testID={`notification-${n.kind}`} style={{ marginHorizontal: space.lg, marginTop: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md,
                  borderRadius: radius.card, backgroundColor: unread ? colors.raised : colors.card, borderWidth: 1, borderColor: colors.line }}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`${n.display_name}${n.group ? t(' in {group}', { group: n.group }) : ''} ${text(n)}`} onPress={() => open(n)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                    <View>
                      <Emblem emblem={emblemOrDefault(n.emblem, n.seed)} name={n.display_name} size={42} />
                      {n.kind === 'message' || n.kind === 'post_like' || n.kind === 'post_comment' ? (
                        <View style={{ position: 'absolute', right: -4, bottom: -4, width: 20, height: 20, borderRadius: 10, backgroundColor: n.kind === 'post_like' ? colors.danger : colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.card }}>
                          <Ionicons name={n.kind === 'post_like' ? 'heart' : 'chatbubble'} size={10} color={n.kind === 'post_like' ? '#fff' : colors.accentText} />
                        </View>
                      ) : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={2} style={{ color: colors.text, fontSize: 15, lineHeight: 20 }}>
                        <Text style={{ fontWeight: '800' }}>{n.display_name}</Text>
                        {n.group ? <>{t(' in ')}<Text style={{ fontWeight: '800' }}>{n.group}</Text></> : null}{n.kind === 'message' ? ': ' : ' '}
                        <Text style={{ fontWeight: unread && n.kind === 'message' ? '700' : '400' }}>{text(n)}</Text>
                      </Text>
                      <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>{ago(n.at)}</Text>
                    </View>
                    {unread ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accent }} /> : null}
                  </Pressable>
                  {done[n.id] ? <Text testID="notification-done" style={{ color: colors.muted, fontSize: 13, marginLeft: 42 + space.md, marginTop: 6 }}>{done[n.id]}</Text>
                    : n.kind === 'follow_request' || (n.kind === 'new_follower' && !n.following) ? (
                      <View style={{ flexDirection: 'row', gap: space.sm, marginLeft: 42 + space.md, marginTop: 6 }}>
                        {n.kind === 'follow_request' ? (
                          <>
                            <Pill testID="notification-approve" primary title={t('Approve')} onPress={() => act(n.id, () => answerRequest(n.seed, true), t('Approved'))} />
                            <Pill testID="notification-decline" title={t('Decline')} onPress={() => act(n.id, () => answerRequest(n.seed, false), t('Declined'))} />
                          </>
                        ) : <Pill testID="notification-follow-back" primary title={t('Follow back')} onPress={() => act(n.id, () => follow(n.seed, true), t('Done'))} />}
                      </View>
                    ) : null}
                </View>
              </Column>
            );
          }}
        />
      )}
    </Screen>
  );
}
