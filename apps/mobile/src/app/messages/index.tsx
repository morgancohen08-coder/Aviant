/**
 * Messages: a row of friends to start a chat with, a search, then chats with
 * friends and groups, newest first, each on its own row with a big picture.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import ChatAvatar from '../../components/ChatAvatar';
import { Button, Column, ErrorText, Loading, Screen } from '../../components/ui';
import { conversations, friends, shortAgo, type Conversation, type Friend } from '../../lib/chat';
import { refreshBell } from '../../lib/notifications';
import { colors, space, type } from '../../theme';
import { t } from '../../lib/i18n';

const AVATAR = 56;

export default function Messages() {
  const [list, setList] = useState<Conversation[] | null>(null);
  const [pals, setPals] = useState<Friend[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    friends().then(setPals).catch(() => {});
    try { setList(await conversations()); setError(''); refreshBell(); } catch (e) { setError((e as Error).message); setList((x) => x ?? []); }
  }, []);
  useFocusEffect(useCallback(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feed'));
  const q = query.trim().toLowerCase();
  const shown = (list ?? []).filter((c) => !q || c.title.toLowerCase().includes(q) || (c.display_name ?? '').toLowerCase().includes(q));

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.sm, backgroundColor: colors.card }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={back} hitSlop={12} style={{ padding: 4 }}>
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </Pressable>
        <Text style={[type.title, { color: colors.text, flex: 1 }]} numberOfLines={1}>{t('Messages')}</Text>
        <Pressable testID="new-group" accessibilityRole="button" accessibilityLabel={t('New group')} onPress={() => router.push('/messages/new')} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons name="create-outline" size={26} color={colors.text} />
        </Pressable>
      </View>
      {!list ? <Loading /> : (
        <FlatList
          data={shown}
          keyExtractor={(c) => c.id}
          style={{ backgroundColor: colors.card }}
          contentContainerStyle={{ paddingBottom: space.xxl }}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListHeaderComponent={
            <Column>
              <View style={{ marginHorizontal: space.lg, marginTop: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.raised }}>
                <Ionicons name="search" size={18} color={colors.muted} />
                <TextInput testID="messages-search" accessibilityLabel={t('Search')} placeholder={t('Search')} placeholderTextColor={colors.muted} value={query} onChangeText={setQuery}
                  style={{ flex: 1, paddingVertical: 10, fontSize: 16, color: colors.text }} />
              </View>
              {pals.length && !q ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.lg }}>
                  {pals.map((f) => (
                    <Pressable key={f.seed} testID="friend-chip" accessibilityRole="button" accessibilityLabel={`Message ${f.name}`} onPress={() => router.push(`/messages/${f.seed}`)}
                      style={{ width: 72, alignItems: 'center', gap: 6 }}>
                      <ChatAvatar pilot={{ seed: f.seed, name: f.name, emblem: f.emblem }} size={64} />
                      <Text numberOfLines={1} style={{ color: colors.text, fontSize: 12 }}>{f.name}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
              <Text style={{ marginHorizontal: space.lg, marginTop: space.lg, marginBottom: space.xs, color: colors.text, fontSize: 16, fontWeight: '800' }}>{t('Chats')}</Text>
              {error ? <View style={{ marginHorizontal: space.lg }}><ErrorText>{error}</ErrorText></View> : null}
            </Column>
          }
          ListEmptyComponent={
            <Column>
              <View style={{ alignItems: 'center', padding: space.xl, gap: space.sm }}>
                <Ionicons name="chatbubbles-outline" size={44} color={colors.faint} />
                <Text style={{ color: colors.muted }}>{q ? t('No chats match.') : t('No messages yet.')}</Text>
                {q ? null : <Button icon="people-outline" kind="plain" title={t('Find pilots')} onPress={() => router.push('/pilots')} />}
              </View>
            </Column>
          }
          renderItem={({ item: c, index }) => {
            const group = c.kind === 'group';
            const lead = c.last_mine ? t('You: ') : group ? `${c.last_sender}: ` : '';
            const unread = c.unread > 0;
            return (
              <Column>
                <Pressable testID="conversation" accessibilityRole="button" accessibilityLabel={(group ? t('Group {name}', { name: c.title }) : t('Messages with {name}', { name: c.title })) + (unread ? t(', {n} unread', { n: c.unread }) : '')}
                  onPress={() => router.push(`/messages/${c.id}`)}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 12, paddingHorizontal: space.lg,
                    backgroundColor: pressed ? colors.raised : 'transparent' })}>
                  <ChatAvatar pilot={c.seed ? { seed: c.seed, name: c.display_name ?? c.title, emblem: c.emblem } : null} group={group || undefined} size={AVATAR} />
                  <View style={{ flex: 1, gap: 3, alignSelf: 'stretch', justifyContent: 'center' }}>
                    <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16, fontWeight: unread ? '800' : '500' }}>{c.title}</Text>
                    <Text numberOfLines={1} style={{ color: unread ? colors.text : colors.muted, fontSize: 14, fontWeight: unread ? '700' : '400' }}>
                      {lead}{c.last_body}<Text style={{ color: colors.muted, fontWeight: '400' }}>{` · ${shortAgo(c.last_at)}`}</Text>
                    </Text>
                  </View>
                  {unread ? <View testID="unread-badge" accessibilityLabel={`${c.unread} unread`} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent }} /> : null}
                </Pressable>
                {index < shown.length - 1 ? <View style={{ height: 1, backgroundColor: colors.line, marginLeft: space.lg + AVATAR + space.md, marginRight: space.lg }} /> : null}
              </Column>
            );
          }}
        />
      )}
    </Screen>
  );
}
