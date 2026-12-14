/** Messages: chats with friends (pilots who follow you and whom you follow) and groups, newest first. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import ChatAvatar from '../../components/ChatAvatar';
import { Button, Card, Column, ErrorText, Loading, P, Screen } from '../../components/ui';
import { conversations, markDelivered, msgTime, type Conversation } from '../../lib/chat';
import { colors, space, type } from '../../theme';

export default function Messages() {
  const [list, setList] = useState<Conversation[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    markDelivered();
    try { setList(await conversations()); setError(''); } catch (e) { setError((e as Error).message); setList((x) => x ?? []); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feed'));
  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.md, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.line }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} hitSlop={12} style={{ padding: 4 }}>
          <Ionicons name="chevron-back" size={24} color={colors.accent} />
        </Pressable>
        <Text style={[type.h, { color: colors.text, flex: 1, fontWeight: '800' }]} numberOfLines={1}>Messages</Text>
        <Pressable testID="new-group" accessibilityRole="button" accessibilityLabel="New group" onPress={() => router.push('/messages/new')} hitSlop={8} style={{ padding: 6 }}>
          <Ionicons name="create-outline" size={24} color={colors.accent} />
        </Pressable>
      </View>
      {!list ? <Loading /> : (
        <FlatList
          data={list}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ paddingBottom: space.xl, paddingTop: space.sm }}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListHeaderComponent={error ? <Column><View style={{ marginHorizontal: space.lg }}><ErrorText>{error}</ErrorText></View></Column> : undefined}
          ListEmptyComponent={<Column><Card><P muted>No messages yet.</P><Button icon="people-outline" kind="plain" title="Find pilots" onPress={() => router.push('/pilots')} /></Card></Column>}
          renderItem={({ item: c }) => {
            const group = c.kind === 'group';
            const lead = c.last_mine ? 'You: ' : group ? `${c.last_sender}: ` : '';
            return (
              <Column>
                <Pressable testID="conversation" accessibilityRole="button" accessibilityLabel={`${group ? 'Group' : 'Messages with'} ${c.title}${c.unread ? `, ${c.unread} unread` : ''}`}
                  onPress={() => router.push(`/messages/${c.id}`)}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, marginHorizontal: space.md, paddingVertical: space.md, paddingHorizontal: space.md,
                    borderRadius: 18, backgroundColor: pressed ? colors.raised : 'transparent' })}>
                  <ChatAvatar pilot={c.seed ? { seed: c.seed, name: c.display_name ?? c.title, emblem: c.emblem } : null} group={group || undefined} size={52} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.sm }}>
                      <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: c.unread ? '900' : '700' }}>{c.title}</Text>
                      <Text style={{ color: c.unread ? colors.accent : colors.muted, fontSize: 12, fontWeight: c.unread ? '700' : '400' }}>{msgTime(c.last_at)}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      <Text numberOfLines={1} style={{ flex: 1, color: c.unread ? colors.text : colors.muted, fontSize: 14, fontWeight: c.unread ? '700' : '400' }}>{lead}{c.last_body}</Text>
                      {c.unread ? <View testID="unread-badge" style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ color: colors.accentText, fontSize: 12, fontWeight: '800' }}>{c.unread}</Text>
                      </View> : null}
                    </View>
                  </View>
                </Pressable>
              </Column>
            );
          }}
        />
      )}
    </Screen>
  );
}
