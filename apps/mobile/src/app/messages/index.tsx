/** Messages: conversations with pilots you follow and who follow you, newest first. */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { emblemOrDefault } from '@airspace/core';
import Emblem from '../../components/Emblem';
import { Button, Card, Column, ErrorText, Loading, P, Screen, TopBar } from '../../components/ui';
import { conversations, msgTime, type Conversation } from '../../lib/social';
import { colors, space } from '../../theme';

export default function Messages() {
  const [list, setList] = useState<Conversation[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try { setList(await conversations()); setError(''); } catch (e) { setError((e as Error).message); setList((x) => x ?? []); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feed'));
  return (
    <Screen>
      <TopBar title="Messages" onBack={back} />
      {!list ? <Loading /> : (
        <FlatList
          data={list}
          keyExtractor={(c) => c.seed}
          contentContainerStyle={{ paddingBottom: space.xl }}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListHeaderComponent={error ? <Column><View style={{ marginHorizontal: space.lg }}><ErrorText>{error}</ErrorText></View></Column> : undefined}
          ListEmptyComponent={<Column><Card><P muted>No messages yet.</P><Button icon="people-outline" kind="plain" title="Find pilots" onPress={() => router.push('/pilots')} /></Card></Column>}
          renderItem={({ item: c }) => (
            <Column>
              <Pressable testID="conversation" accessibilityRole="button" accessibilityLabel={`Messages with ${c.display_name}${c.unread ? `, ${c.unread} unread` : ''}`}
                onPress={() => router.push(`/messages/${c.seed}`)}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, marginHorizontal: space.lg, marginTop: space.md, padding: space.md,
                  borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.85 : 1 })}>
                <Emblem emblem={emblemOrDefault(c.emblem, c.seed)} name={c.display_name} size={44} />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
                    <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: c.unread ? '900' : '700' }}>{c.display_name}</Text>
                    <Text style={{ color: colors.muted, fontSize: 13 }}>{msgTime(c.last_at)}</Text>
                  </View>
                  <Text numberOfLines={1} style={{ color: c.unread ? colors.text : colors.muted, fontSize: 14, fontWeight: c.unread ? '700' : '400' }}>{c.last_mine ? 'You: ' : ''}{c.last_body}</Text>
                </View>
                {c.unread ? <View testID="unread-badge" style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: colors.accentText, fontSize: 12, fontWeight: '800' }}>{c.unread}</Text>
                </View> : null}
              </Pressable>
            </Column>
          )}
        />
      )}
    </Screen>
  );
}
