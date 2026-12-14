/**
 * A conversation with one pilot. Text only. New messages are fetched every few
 * seconds while the screen is open (never pushed). Tap one of their messages
 * to report it; the ••• menu reports or blocks the pilot.
 */
import { emblemOrDefault } from '@airspace/core';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import Emblem from '../../components/Emblem';
import PilotActions, { type Target } from '../../components/PilotActions';
import { Button, ErrorText, Field, Icon, Loading, Screen } from '../../components/ui';
import { refreshBell } from '../../lib/notifications';
import { MAX_MESSAGE, msgTime, reportMessage, sendMessage, thread, type Message, type Thread } from '../../lib/social';
import { colors, radius, space } from '../../theme';

const POLL_MS = 5000;

export default function Conversation() {
  const { seed } = useLocalSearchParams<{ seed: string }>();
  const [t, setT] = useState<Thread | null>(null);
  const [older, setOlder] = useState<Message[]>([]);
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/messages'));

  const load = useCallback(async () => {
    try { const x = await thread(seed); setT(x); setError(''); refreshBell(); if (!older.length) setMore(x.messages.length >= 50); } catch (e) { setError((e as Error).message); }
  }, [seed, older.length]);
  useFocusEffect(useCallback(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load]));
  const count = (t?.messages.length ?? 0) + older.length;
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50); }, [t?.messages[t.messages.length - 1]?.id]);

  const loadOlder = async () => {
    const first = (older[0] ?? t?.messages[0])?.id;
    if (!first) return;
    const x = await thread(seed, first).catch(() => null);
    if (x) { setOlder((o) => [...x.messages, ...o]); setMore(x.messages.length >= 50); }
  };
  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true); setError('');
    try { await sendMessage(seed, body); setText(''); await load(); } catch (e) { setError((e as Error).message); }
    setSending(false);
  };

  if (!t) return <Screen><Header /><View style={{ padding: space.lg }}>{error ? <ErrorText>{error}</ErrorText> : <Loading />}</View></Screen>;
  const all = [...older, ...t.messages];
  const lastMine = [...all].reverse().find((m) => m.mine);
  return (
    <Screen>
      <Header t={t} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={0}>
        <ScrollView ref={scroll} testID="messages" contentContainerStyle={{ padding: space.lg, gap: space.sm, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
          {more ? <Button title="Earlier messages" kind="plain" icon="time-outline" onPress={loadOlder} /> : null}
          {count === 0 ? <Text style={{ color: colors.muted, textAlign: 'center', marginTop: space.xl }}>No messages yet.</Text> : null}
          {all.map((m) => (
            <View key={m.id} style={{ alignItems: m.mine ? 'flex-end' : 'flex-start' }}>
              <Pressable testID={m.mine ? 'my-message' : 'their-message'} disabled={m.mine || m.removed}
                accessibilityRole={m.mine ? undefined : 'button'} accessibilityLabel={m.mine ? undefined : `Message from ${t.display_name}: ${m.body ?? 'removed'}. Tap for options.`}
                onPress={() => setPicked((p) => (p === m.id ? null : m.id))}
                style={{ maxWidth: '82%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20,
                  borderBottomRightRadius: m.mine ? 6 : 20, borderBottomLeftRadius: m.mine ? 20 : 6,
                  backgroundColor: m.mine ? colors.accent : colors.raised, borderWidth: m.mine ? 0 : 1, borderColor: colors.line }}>
                <Text selectable style={{ color: m.mine ? colors.accentText : colors.text, fontSize: 16, lineHeight: 22, fontStyle: m.removed ? 'italic' : 'normal' }}>
                  {m.removed ? 'Message removed' : m.body}
                </Text>
              </Pressable>
              <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2, marginHorizontal: 6 }}>
                {msgTime(m.at)}{m === lastMine && t.their_read_id >= m.id ? ' · Seen' : ''}
              </Text>
              {picked === m.id ? <ReportRow id={m.id} onDone={() => setPicked(null)} /> : null}
            </View>
          ))}
        </ScrollView>
        {t.can_message ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, padding: space.md, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.card }}>
            <TextInput testID="message-input" accessibilityLabel="Message" placeholder="Message" placeholderTextColor={colors.muted} value={text} onChangeText={setText}
              multiline maxLength={MAX_MESSAGE} onSubmitEditing={send} blurOnSubmit={false}
              style={{ flex: 1, maxHeight: 120, minHeight: 44, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 22, fontSize: 16, color: colors.text, backgroundColor: colors.raised, borderWidth: 1.5, borderColor: colors.line }} />
            <Pressable testID="send-message" accessibilityRole="button" accessibilityLabel="Send" onPress={send} disabled={!text.trim() || sending}
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', opacity: !text.trim() || sending ? 0.45 : 1 }}>
              <Icon name="arrow-up" size={22} color={colors.accentText} />
            </Pressable>
          </View>
        ) : (
          <Text testID="cannot-message" style={{ padding: space.lg, color: colors.muted, textAlign: 'center', borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.card }}>
            You can message pilots who follow you and whom you follow.
          </Text>
        )}
        {error ? <View style={{ paddingHorizontal: space.lg, backgroundColor: colors.card }}><ErrorText>{error}</ErrorText></View> : null}
      </KeyboardAvoidingView>
      <PilotActions target={target} onClose={() => setTarget(null)} onBlocked={() => router.replace('/messages')} />
    </Screen>
  );

  function Header({ t: h }: { t?: Thread }) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.line }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} hitSlop={12} style={{ padding: 6 }}><Icon name="chevron-back" size={24} color={colors.accent} /></Pressable>
        {h ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${h.display_name}'s profile`} onPress={() => router.push(`/pilot/${h.seed}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flex: 1 }}>
            <Emblem emblem={emblemOrDefault(h.emblem, h.seed)} name={h.display_name} size={34} />
            <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '800', color: colors.text, flex: 1 }}>{h.display_name}</Text>
          </Pressable>
        ) : <View style={{ flex: 1 }} />}
        {h ? (
          <Pressable testID="conversation-menu" accessibilityRole="button" accessibilityLabel="Report or block" hitSlop={12} onPress={() => setTarget({ kind: 'pilot', seed: h.seed, name: h.display_name })} style={{ padding: 10 }}>
            <Icon name="ellipsis-horizontal" color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
    );
  }
}

function ReportRow({ id, onDone }: { id: number; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  return (
    <View testID="message-actions" style={{ width: '100%', maxWidth: 420, marginTop: space.xs, padding: space.md, borderRadius: radius.button, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
      {done ? (
        <>
          <Text testID="message-reported" style={{ color: colors.text }}>{done}</Text>
          <Button title="Done" kind="plain" onPress={onDone} />
        </>
      ) : (
        <>
          <Field label="Anything we should know? (optional)" value={note} onChangeText={setNote} maxLength={500} />
          <Button testID="report-message" icon="flag-outline" kind="plain" title="Report message" onPress={async () => {
            const e = await reportMessage(id, note);
            if (e) setError(e); else setDone('Thanks. We\'ll look at it. The pilot isn\'t told who reported them.');
          }} />
          <ErrorText>{error}</ErrorText>
        </>
      )}
    </View>
  );
}
