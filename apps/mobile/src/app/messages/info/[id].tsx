/**
 * Chat details: members, nicknames (only you see the ones you give), and for
 * a group its name, adding friends and leaving.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { MAX_GROUP_TITLE, MAX_NICKNAME } from '@airspace/core';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import ChatAvatar from '../../../components/ChatAvatar';
import { Button, Column, ErrorText, Loading, Screen, TopBar } from '../../../components/ui';
import { leaveGroup, renameGroup, setNickname, thread, type Member, type Thread } from '../../../lib/chat';
import { colors, radius, space } from '../../../theme';
import { t, tn } from '../../../lib/i18n';

export default function ChatInfo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [th, setT] = useState<Thread | null>(null);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [nick, setNick] = useState('');
  const [leaving, setLeaving] = useState(false);
  const load = useCallback(async () => {
    try { setT(await thread(id)); setError(''); } catch (e) { setError((e as Error).message); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const back = () => (router.canGoBack() ? router.back() : router.replace(`/messages/${id}`));
  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try { await fn(); await load(); return true; } catch (e) { setError((e as Error).message); return false; }
  };

  if (!th) return <Screen><TopBar title={t('Details')} onBack={back} />{error ? <View style={{ padding: space.lg }}><ErrorText>{error}</ErrorText></View> : <Loading />}</Screen>;
  const group = th.kind === 'group';
  const others = th.members.filter((m) => !m.is_me);
  const me = th.members.find((m) => m.is_me);
  const members = group && me ? [...others, me] : others;
  return (
    <Screen>
      <TopBar title={t('Details')} onBack={back} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
        <Column>
          <View style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.xl }}>
            <ChatAvatar pilot={group ? undefined : others[0]} group={group ? others : undefined} size={88} />
            {renaming !== null ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.lg }}>
                <TextInput testID="group-rename" accessibilityLabel={t('Group name')} value={renaming} onChangeText={setRenaming} maxLength={MAX_GROUP_TITLE} autoFocus
                  style={{ flex: 1, fontSize: 20, fontWeight: '800', color: colors.text, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.raised, borderWidth: 1.5, borderColor: colors.line }} />
                <Pressable testID="save-group-name" accessibilityRole="button" accessibilityLabel={t('Save name')} onPress={async () => { if (await run(() => renameGroup(th.id, renaming))) setRenaming(null); }} style={{ padding: 10 }}>
                  <Ionicons name="checkmark-circle" size={30} color={colors.accent} />
                </Pressable>
              </View>
            ) : (
              <Pressable testID="info-title" disabled={!group || !th.can_message} accessibilityRole={group ? 'button' : undefined} accessibilityLabel={group ? t('{name}, rename', { name: th.title }) : th.title}
                onPress={() => setRenaming(th.title)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.lg }}>
                <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, textAlign: 'center' }}>{th.title}</Text>
                {group && th.can_message ? <Ionicons name="pencil" size={16} color={colors.muted} /> : null}
              </Pressable>
            )}
            {group ? <Text style={{ color: colors.muted }}>{tn(th.members.length, '{n} pilot', '{n} pilots')}</Text> : null}
          </View>

          <Text style={{ marginHorizontal: space.lg, marginBottom: space.xs, color: colors.muted, fontWeight: '700', fontSize: 13 }}>{group ? t('Members') : t('Nickname')}</Text>
          <View style={{ marginHorizontal: space.lg, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
            {members.map((m, i) => (
              <MemberRow key={m.seed} m={m} divider={i > 0} editing={editing === m.seed} nick={nick} setNick={setNick}
                onEdit={() => { setEditing(m.seed); setNick(m.nickname ?? ''); }}
                onSave={async () => { if (await run(() => setNickname(m.seed, nick.trim() || null))) setEditing(null); }}
                onCancel={() => setEditing(null)} />
            ))}
          </View>

          {group && th.can_message ? (
            <View style={{ marginHorizontal: space.lg, marginTop: space.md }}>
              <Button testID="add-to-group" kind="plain" icon="person-add-outline" title={t('Add friends')} onPress={() => router.push(`/messages/new?to=${th.id}`)} />
              {leaving
                ? <Button testID="confirm-leave-group" kind="danger" icon="exit-outline" title={t('Leave for good')} onPress={async () => { if (await run(() => leaveGroup(th.id))) router.replace('/messages'); }} />
                : <Button testID="leave-group" kind="danger" icon="exit-outline" title={t('Leave group')} onPress={() => setLeaving(true)} />}
            </View>
          ) : !group && others[0] ? (
            <View style={{ marginHorizontal: space.lg, marginTop: space.md }}>
              <Button kind="plain" icon="person-outline" title={t('View profile')} onPress={() => router.push(`/pilot/${others[0]!.seed}`)} />
            </View>
          ) : null}
          <View style={{ marginHorizontal: space.lg }}><ErrorText>{error}</ErrorText></View>
        </Column>
      </ScrollView>
    </Screen>
  );
}

function MemberRow({ m, divider, editing, nick, setNick, onEdit, onSave, onCancel }: {
  m: Member; divider: boolean; editing: boolean; nick: string; setNick: (s: string) => void; onEdit: () => void; onSave: () => void; onCancel: () => void;
}) {
  return (
    <View testID="member" style={{ borderTopWidth: divider ? 1 : 0, borderColor: colors.line, padding: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Pressable disabled={m.is_me} accessibilityRole="button" accessibilityLabel={`${m.name}'s profile`} onPress={() => router.push(`/pilot/${m.seed}`)}>
          <ChatAvatar pilot={m} size={40} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>{m.is_me ? t('{name} (you)', { name: m.name }) : m.name}</Text>
          {m.nickname ? <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13 }}>{m.display_name}</Text> : null}
        </View>
        {!m.is_me && !editing ? (
          <Pressable testID="edit-nickname" accessibilityRole="button" accessibilityLabel={m.nickname ? `Change nickname for ${m.display_name}` : `Give ${m.display_name} a nickname`} onPress={onEdit} hitSlop={8}
            style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.raised }}>
            <Text style={{ color: colors.accent, fontWeight: '700', fontSize: 13 }}>{m.nickname ? t('Edit nickname') : t('Add nickname')}</Text>
          </Pressable>
        ) : null}
      </View>
      {editing ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm }}>
          <TextInput testID="nickname-input" accessibilityLabel={t('Nickname')} placeholder={m.display_name} placeholderTextColor={colors.muted} value={nick} onChangeText={setNick} maxLength={MAX_NICKNAME} autoFocus
            style={{ flex: 1, fontSize: 16, color: colors.text, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.raised, borderWidth: 1.5, borderColor: colors.line }} />
          <Pressable testID="save-nickname" accessibilityRole="button" accessibilityLabel={t('Save nickname')} onPress={onSave} style={{ padding: 6 }}>
            <Ionicons name="checkmark-circle" size={30} color={colors.accent} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Cancel')} onPress={onCancel} style={{ padding: 6 }}>
            <Ionicons name="close-circle" size={30} color={colors.faint} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
