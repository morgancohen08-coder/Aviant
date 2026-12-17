/**
 * New group: a name and at least two friends (pilots who follow you and whom
 * you follow). With ?to=<group id> it adds friends to that group instead.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { MAX_GROUP, MAX_GROUP_TITLE, emblemOrDefault } from '@airspace/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import Emblem from '../../components/Emblem';
import { Button, Card, Column, ErrorText, Loading, P, Screen, TopBar } from '../../components/ui';
import { addMembers, createGroup, friends, thread, type Friend } from '../../lib/chat';
import { colors, space } from '../../theme';
import { t } from '../../lib/i18n';

export default function NewGroup() {
  const { to } = useLocalSearchParams<{ to?: string }>();
  const [list, setList] = useState<Friend[] | null>(null);
  const [inGroup, setInGroup] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    friends().then(setList).catch((e) => { setError((e as Error).message); setList([]); });
    if (to) thread(to).then((t) => setInGroup(new Set(t.members.map((m) => m.seed)))).catch(() => {});
  }, [to]);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/messages'));
  const room = MAX_GROUP - (to ? inGroup.size : 1);
  const toggle = (seed: string) => setPicked((p) => (p.includes(seed) ? p.filter((s) => s !== seed) : p.length >= room ? p : [...p, seed]));
  const ready = to ? picked.length > 0 : picked.length >= 2 && !!title.trim();
  const go = async () => {
    setBusy(true); setError('');
    try {
      if (to) { await addMembers(to, picked); back(); } else { const id = await createGroup(title.trim(), picked); router.replace(`/messages/${id}`); }
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const shown = (list ?? []).filter((f) => !inGroup.has(f.seed));
  return (
    <Screen>
      <TopBar title={to ? t('Add to group') : t('New group')} onBack={back} />
      {!list ? <Loading /> : (
        <FlatList
          data={shown}
          keyExtractor={(f) => f.seed}
          contentContainerStyle={{ paddingBottom: 140 }}
          ListHeaderComponent={
            <Column>
              {to ? null : (
                <View style={{ marginHorizontal: space.lg, marginTop: space.lg }}>
                  <TextInput testID="group-title" accessibilityLabel={t('Group name')} placeholder={t('Group name')} placeholderTextColor={colors.muted} value={title} onChangeText={setTitle} maxLength={MAX_GROUP_TITLE}
                    style={{ fontSize: 20, fontWeight: '700', color: colors.text, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 16, backgroundColor: colors.raised, borderWidth: 1.5, borderColor: colors.line }} />
                </View>
              )}
              <Text style={{ marginHorizontal: space.lg, marginTop: space.lg, marginBottom: space.xs, color: colors.muted, fontWeight: '700', fontSize: 13 }}>
                {t('Friends')}{picked.length ? ` · ${picked.length}` : ''}
              </Text>
            </Column>
          }
          ListEmptyComponent={<Column><Card><P muted>{t('No friends to add yet.')}</P></Card></Column>}
          renderItem={({ item: f }) => {
            const on = picked.includes(f.seed);
            return (
              <Column>
                <Pressable testID="group-friend" accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={f.name} onPress={() => toggle(f.seed)}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, marginHorizontal: space.md, padding: space.md, borderRadius: 16, backgroundColor: pressed ? colors.raised : 'transparent' })}>
                  <Emblem emblem={emblemOrDefault(f.emblem, f.seed)} name={f.display_name} size={42} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>{f.name}</Text>
                    {f.name !== f.display_name ? <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13 }}>{f.display_name}</Text> : null}
                  </View>
                  <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: on ? colors.accent : colors.faint, backgroundColor: on ? colors.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                    {on ? <Ionicons name="checkmark" size={16} color={colors.accentText} /> : null}
                  </View>
                </Pressable>
              </Column>
            );
          }}
        />
      )}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.lg, backgroundColor: colors.card, borderTopWidth: 1, borderColor: colors.line }}>
        <Column>
          <ErrorText>{error}</ErrorText>
          <Button testID="create-group" title={to ? t('Add') : t('Start group')} icon={to ? 'person-add-outline' : 'people-outline'} onPress={go} disabled={!ready || busy} />
        </Column>
      </View>
    </Screen>
  );
}
