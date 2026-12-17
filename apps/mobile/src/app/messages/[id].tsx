/**
 * A chat, with one pilot or a group. Bubbles run together when one pilot
 * sends several in a row, days get a heading (Zulu), and my latest message
 * says Sent, Delivered or Seen (Seen by N in a group). Hold a message (tap on
 * the web) to react or report it. The + tray sends a photo or a sticker; the
 * smiley opens emoji. New messages are fetched every few seconds while the
 * chat is open: never pushed.
 *
 * The route takes a conversation id, or a pilot's seed for the direct chat
 * with them (opened, or started, on the server).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { chatRuns, emblemOrDefault, emojiOnly, MAX_MESSAGE, REACTIONS, receipt, STICKERS } from '@airspace/core';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import ChatAvatar from '../../components/ChatAvatar';
import Emblem from '../../components/Emblem';
import PilotActions, { type Target } from '../../components/PilotActions';
import Sticker from '../../components/Sticker';
import { gameName } from '../../lib/gameText';
import { Button, ErrorText, Field, Loading, Screen } from '../../components/ui';
import { chatPhotoUrls, isSeed, msgTime, openDirect, react, reportMessage, sendPhoto, sendSticker, sendText, thread, type Member, type Message, type SharedPost, type Thread } from '../../lib/chat';
import { refreshBell } from '../../lib/notifications';
import { supabase } from '../../lib/supabase';
import { photoUrls as postPhotoUrls, pickPhotos, shrinkPhoto } from '../../lib/posts';
import { colors, radius, scheme, shade, space } from '../../theme';
import { t, tn } from '../../lib/i18n';

const POLL_MS = 5000;
const EMOJI = ['😀', '😂', '😍', '😎', '🤩', '😅', '🙌', '👏', '👍', '🙏', '💪', '🔥', '❤️', '✈️', '🛩️', '🚁', '🪂', '🛫', '🛬', '🌤️', '☀️', '🌧️', '🌬️', '🌈', '🗺️', '📍', '⛽', '☕', '🍔', '🎉', '🏆', '👀'];

type Panel = null | 'tray' | 'stickers' | 'emoji';

export default function Chat() {
  const { id: param } = useLocalSearchParams<{ id: string }>();
  const [conv, setConv] = useState<string | null>(isSeed(param) ? null : param);
  const [th, setT] = useState<Thread | null>(null);
  const [older, setOlder] = useState<Message[]>([]);
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [picked, setPicked] = useState<Message | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const scroll = useRef<ScrollViewInstance>(null);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/messages'));

  // A seed opens (or starts) the direct chat with that pilot. Before you follow
  // each other there's no chat yet: show the pilot and what's missing instead.
  const [pre, setPre] = useState<Pal | null>(null);
  const [why, setWhy] = useState('');
  useEffect(() => {
    if (!isSeed(param)) { setConv(param); return; }
    openDirect(param).then((c) => { setConv(c); router.setParams({ id: c }); }).catch(async (e) => {
      const { data } = await supabase.rpc('pilot_profile', { p_seed: param });
      const p = data as (Pal & FollowState) | null;
      if (p && !p.is_me) { setPre({ seed: param, display_name: p.display_name, emblem: p.emblem }); setWhy(whyNot(p)); } else setError((e as Error).message);
    });
  }, [param]);
  // In a direct chat you can't write in, say which side of the follow is missing.
  const other = th?.kind === 'direct' ? th.members.find((m) => !m.is_me) : undefined;
  const closed = !!th && th.kind === 'direct' && !th.can_message;
  useEffect(() => {
    if (!closed || !other) return;
    supabase.rpc('pilot_profile', { p_seed: other.seed }).then(({ data }) => setWhy(whyNot({ ...(data as FollowState | null ?? {}), display_name: other.name })));
  }, [closed, other?.seed]);

  // A reaction shows at once (under 400 ms feels instant); the server catches
  // up behind it, and a refusal puts the chat back as the server has it.
  const reactNow = (m: Message, emoji: string | null) => {
    const edit = (list: Message[]) => list.map((x) => (x.id !== m.id ? x
      : { ...x, reactions: [...x.reactions.filter((r) => !r.mine), ...(emoji ? [{ emoji, mine: true }] : [])] }));
    setT((cur) => (cur ? { ...cur, messages: edit(cur.messages) } : cur));
    setOlder(edit);
    setPicked(null);
    react(m.id, emoji).then(() => load(), (e) => { setError((e as Error).message); load(); });
  };
  const load = useCallback(async () => {
    if (!conv) return;
    try { const x = await thread(conv); setT(x); setError(''); refreshBell(); if (!older.length) setMore(x.messages.length >= 50); } catch (e) { setError((e as Error).message); }
  }, [conv, older.length]);
  useFocusEffect(useCallback(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load]));

  const all = useMemo(() => [...older, ...(th?.messages ?? [])], [older, th]);
  const lastId = all[all.length - 1]?.id;
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 60); }, [lastId]);
  const photoPaths = all.flatMap((m) => (m.photo ? [m.photo.path] : [])).join('|');
  useEffect(() => { if (photoPaths) chatPhotoUrls(photoPaths.split('|')).then(setUrls).catch(() => {}); }, [photoPaths]);

  const loadOlder = async () => {
    const first = all[0]?.id;
    if (!first || !conv) return;
    const x = await thread(conv, first).catch(() => null);
    if (x) { setOlder((o) => [...x.messages, ...o]); setMore(x.messages.length >= 50); }
  };
  const run = async (fn: () => Promise<unknown>) => {
    if (sending || !conv) return;
    setSending(true); setError('');
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); }
    setSending(false);
  };
  const send = () => { const body = text.trim(); if (body) run(async () => { await sendText(conv!, body); setText(''); }); };
  const sticker = (id: string) => { setPanel(null); run(() => sendSticker(conv!, id)); };
  const photo = async () => {
    setPanel(null);
    const picked = await pickPhotos(1).catch(() => null);
    if (!picked?.[0]) return;
    run(async () => sendPhoto(conv!, await shrinkPhoto(picked[0]!)));
  };

  if (!th && pre) {
    return (
      <Screen>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.line }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={back} hitSlop={12} style={{ padding: 6 }}><Ionicons name="chevron-back" size={24} color={colors.accent} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`${pre.display_name}'s profile`} onPress={() => router.push(`/pilot/${pre.seed}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flex: 1 }}>
            <ChatAvatar pilot={{ seed: pre.seed, name: pre.display_name, emblem: pre.emblem }} size={38} />
            <Text testID="chat-title" numberOfLines={1} style={{ fontSize: 17, fontWeight: '800', color: colors.text, flex: 1 }}>{pre.display_name}</Text>
          </Pressable>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, backgroundColor: colors.bg }}>
          <ChatAvatar pilot={{ seed: pre.seed, name: pre.display_name, emblem: pre.emblem }} size={72} />
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>{pre.display_name}</Text>
          <Text style={{ color: colors.muted }}>{t('No messages yet.')}</Text>
        </View>
        <Text testID="cannot-message" style={{ padding: space.lg, color: colors.muted, textAlign: 'center', borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.card }}>{why}</Text>
      </Screen>
    );
  }
  if (!th) return <Screen><Header /><View style={{ padding: space.lg }}>{error ? <ErrorText>{error}</ErrorText> : <Loading />}</View></Screen>;
  const group = th.kind === 'group';
  const bySeed = new Map(th.members.map((m) => [m.seed, m]));
  const runs = chatRuns(all);
  const lastMine = [...all].reverse().find((m) => m.mine);
  return (
    <Screen>
      <Header th={th} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={0}>
        <ScrollView ref={scroll} testID="messages" style={{ backgroundColor: colors.bg }}
          contentContainerStyle={{ paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.lg, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
          {more ? <Button title={t('Earlier messages')} kind="plain" icon="time-outline" onPress={loadOlder} /> : null}
          {all.length === 0 ? <Empty th={th} /> : null}
          {all.map((m, i) => {
            const r = runs[i]!;
            const who = bySeed.get(m.seed);
            return (
              <View key={m.id}>
                {r.day ? <DayHeading day={r.day} /> : null}
                <Row m={m} first={r.first} last={r.last} group={group} who={who} url={m.photo ? urls[m.photo.path] : undefined}
                  onActions={() => setPicked(m)} onPhoto={(u) => setViewing(u)} />
                {m === lastMine ? (
                  <Text testID="receipt" style={{ alignSelf: 'flex-end', color: colors.muted, fontSize: 12, fontWeight: '600', marginTop: 3, marginRight: 6 }}>
                    {receipt(m.id, th.members, group)}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
        {th.can_message ? (
          <Composer text={text} setText={setText} send={send} sending={sending} panel={panel} setPanel={setPanel} onPhoto={photo} onSticker={sticker} />
        ) : (
          <Text testID="cannot-message" style={{ padding: space.lg, color: colors.muted, textAlign: 'center', borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.card }}>
            {group ? t("You're not in this group any more.") : why || t('You can message pilots who follow you and whom you follow.')}
          </Text>
        )}
        {error ? <View style={{ paddingHorizontal: space.lg, backgroundColor: colors.card }}><ErrorText>{error}</ErrorText></View> : null}
      </KeyboardAvoidingView>
      {picked ? <MessageActions m={picked} canReact={th.can_message} onClose={() => setPicked(null)} onReact={reactNow} /> : null}
      {viewing ? <PhotoViewer url={viewing} onClose={() => setViewing(null)} /> : null}
      <PilotActions target={target} onClose={() => setTarget(null)} onBlocked={() => router.replace('/messages')} />
    </Screen>
  );

  function Header({ th: h }: { th?: Thread }) {
    const other = h && h.kind === 'direct' ? h.members.find((m) => !m.is_me) : undefined;
    const others = h ? h.members.filter((m) => !m.is_me) : [];
    const sub = !h ? '' : h.kind === 'group' ? tn(h.members.length, '{n} pilot', '{n} pilots') : other?.nickname ? other.display_name : '';
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.line }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={back} hitSlop={12} style={{ padding: 6 }}><Ionicons name="chevron-back" size={24} color={colors.accent} /></Pressable>
        {h ? (
          <Pressable testID="chat-info" accessibilityRole="button" accessibilityLabel={t('{name}, chat details', { name: h.title })} onPress={() => router.push(`/messages/info/${h.id}`)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flex: 1 }}>
            <ChatAvatar pilot={other} group={h.kind === 'group' ? others : undefined} size={38} />
            <View style={{ flex: 1 }}>
              <Text testID="chat-title" numberOfLines={1} style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{h.title}</Text>
              {sub ? <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{sub}</Text> : null}
            </View>
          </Pressable>
        ) : <View style={{ flex: 1 }} />}
        {h && other ? (
          <Pressable testID="conversation-menu" accessibilityRole="button" accessibilityLabel={t('Report or block')} hitSlop={12} onPress={() => setTarget({ kind: 'pilot', seed: other.seed, name: other.display_name })} style={{ padding: 10 }}>
            <Ionicons name="ellipsis-horizontal" size={20} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
    );
  }
}

interface Pal { seed: string; display_name: string; emblem: unknown }
interface FollowState { display_name?: string; is_me?: boolean; following?: boolean; requested?: boolean; follows_you?: boolean; private?: boolean }

/** Which side of the follow is missing, in words. */
function whyNot(p: FollowState): string {
  const name = p.display_name ?? t('This pilot');
  return p.requested ? t('Your follow request is waiting for {name} to approve it. Once you follow each other, you can message.', { name })
    : p.following === false ? t('Follow {name}, and once you follow each other, you can message.', { name })
    : p.follows_you === false ? t('{name} needs to follow you back before you can message.', { name })
    : t('You can message pilots who follow you and whom you follow.');
}

function Empty({ th }: { th: Thread }) {
  const others = th.members.filter((m) => !m.is_me);
  return (
    <View style={{ alignItems: 'center', marginTop: space.xxl, gap: space.md }}>
      <ChatAvatar pilot={th.kind === 'direct' ? others[0] : undefined} group={th.kind === 'group' ? others : undefined} size={72} />
      <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>{th.title}</Text>
      <Text style={{ color: colors.muted }}>{t('No messages yet.')}</Text>
    </View>
  );
}

function DayHeading({ day }: { day: string }) {
  return (
    <View style={{ alignItems: 'center', marginVertical: space.md }}>
      <Text testID="chat-day" style={{ color: colors.muted, fontSize: 12, fontWeight: '700', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.raised, overflow: 'hidden' }}>{day}</Text>
    </View>
  );
}

const AVATAR = 28;

function Row({ m, first, last, group, who, url, onActions, onPhoto }: {
  m: Message; first: boolean; last: boolean; group: boolean; who?: Member; url?: string; onActions: () => void; onPhoto: (url: string) => void;
}) {
  const { width } = useWindowDimensions();
  const mine = m.mine;
  const showAvatar = group && !mine;
  const big = !m.removed && m.kind === 'text' && emojiOnly(m.body);
  const bare = !m.removed && (m.kind === 'sticker' || m.kind === 'photo' || m.kind === 'post' || big);
  const r = 20, tight = 6;
  const corners = mine
    ? { borderTopLeftRadius: r, borderBottomLeftRadius: r, borderTopRightRadius: first ? r : tight, borderBottomRightRadius: last ? r : tight }
    : { borderTopRightRadius: r, borderBottomRightRadius: r, borderTopLeftRadius: first ? r : tight, borderBottomLeftRadius: last ? r : tight };
  const photoW = Math.min(260, width * 0.62);
  const ratio = m.photo?.w && m.photo?.h ? m.photo.w / m.photo.h : 4 / 3;
  const photoH = Math.min(photoW / ratio, 340);
  const name = who?.name ?? t('A pilot');
  const said = m.removed ? t('Message removed') : m.kind === 'sticker' ? t('Sticker') : m.kind === 'photo' ? t('Photo')
    : m.kind === 'post' ? (m.post ? t('Shared {name}\'s post', { name: m.post.name }) : t('Shared a post')) : m.body ?? '';
  const holdOpens = Platform.OS !== 'web';
  const reacts = summarise(m.reactions);

  const content = m.removed ? (
    <Text style={{ color: mine ? colors.accentText : colors.muted, fontSize: 15, fontStyle: 'italic' }}>{t('Message removed')}</Text>
  ) : m.kind === 'post' ? <SharedPostCard post={m.post ?? null} width={photoW} />
    : m.kind === 'sticker' && m.sticker ? <Sticker id={m.sticker} size={128} />
    : m.kind === 'photo' ? (
      url ? <Image testID="chat-photo" source={{ uri: url }} style={{ width: photoW, height: photoH, borderRadius: 18, backgroundColor: colors.raised }} resizeMode="cover" />
        : <View style={{ width: photoW, height: photoH, borderRadius: 18, backgroundColor: colors.raised }} />
    ) : big ? <Text style={{ fontSize: 44, lineHeight: 54 }}>{m.body}</Text>
      : <Text selectable={!holdOpens} style={{ color: mine ? colors.accentText : colors.text, fontSize: 16, lineHeight: 22 }}>{m.body}</Text>;

  return (
    <View style={{ marginTop: first ? space.sm : 2, alignItems: mine ? 'flex-end' : 'flex-start' }}>
      {group && !mine && first ? <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: '700', marginLeft: AVATAR + 14, marginBottom: 2 }}>{name}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, maxWidth: '86%' }}>
        {showAvatar ? (last && who ? <ChatAvatar pilot={who} size={AVATAR} /> : <View style={{ width: AVATAR }} />) : null}
        <View style={{ flexShrink: 1, marginBottom: reacts.length ? 12 : 0 }}>
          <Pressable testID={mine ? 'my-message' : 'their-message'} accessibilityRole="button"
            accessibilityLabel={`${mine ? t('You') : name}: ${said}, ${msgTime(m.at)}`} accessibilityHint={t('Opens reactions and options')}
            onLongPress={onActions} delayLongPress={300}
            onPress={() => (m.kind === 'photo' && url ? onPhoto(url) : m.kind === 'post' && m.post ? router.push(`/post/${m.post.id}`) : !holdOpens ? onActions() : undefined)}
            style={({ pressed }) => [bare ? {} : {
              paddingHorizontal: 14, paddingVertical: 9, ...corners,
              backgroundColor: mine ? colors.accent : scheme === 'dark' ? colors.raised : '#EEF1F7',
            }, { opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
            {content}
          </Pressable>
          {reacts.length ? (
            <Pressable testID="reactions" accessibilityRole="button" accessibilityLabel={`Reactions: ${reacts.map((x) => `${x.emoji} ${x.n}`).join(', ')}`} onPress={onActions}
              style={{ position: 'absolute', bottom: -12, [mine ? 'left' : 'right']: 6, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 6, paddingVertical: 2,
                borderRadius: 999, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.bg,
                shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2 }}>
              {reacts.map((x) => <Text key={x.emoji} style={{ fontSize: 13 }}>{x.emoji}</Text>)}
              {reacts.reduce((a, x) => a + x.n, 0) > 1 ? <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted }}>{reacts.reduce((a, x) => a + x.n, 0)}</Text> : null}
            </Pressable>
          ) : null}
        </View>
      </View>
      {last ? <Text style={{ color: colors.muted, fontSize: 11, marginTop: reacts.length ? 2 : 3, marginHorizontal: showAvatar ? AVATAR + 14 : 6 }}>{msgTime(m.at)}</Text> : null}
    </View>
  );
}

function summarise(rs: Message['reactions']) {
  const out: { emoji: string; n: number }[] = [];
  for (const r of rs) { const x = out.find((o) => o.emoji === r.emoji); if (x) x.n++; else out.push({ emoji: r.emoji, n: 1 }); }
  return out;
}

function Composer({ text, setText, send, sending, panel, setPanel, onPhoto, onSticker }: {
  text: string; setText: (s: string) => void; send: () => void; sending: boolean; panel: Panel; setPanel: (p: Panel) => void;
  onPhoto: () => void; onSticker: (id: string) => void;
}) {
  const can = !!text.trim() && !sending;
  const round = (on: boolean) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: on ? colors.accentSoft : 'transparent' });
  return (
    <View style={{ backgroundColor: colors.card, borderTopWidth: 1, borderColor: colors.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingHorizontal: space.sm, paddingVertical: space.sm, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <Pressable testID="chat-attach" accessibilityRole="button" accessibilityLabel={panel === 'tray' ? t('Close attachments') : t('Photo or sticker')}
          onPress={() => setPanel(panel === 'tray' || panel === 'stickers' ? null : 'tray')} style={[round(panel === 'tray' || panel === 'stickers'), { marginBottom: 2 }]}>
          <Ionicons name={panel === 'tray' || panel === 'stickers' ? 'close' : 'add'} size={26} color={colors.accent} />
        </Pressable>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', borderRadius: 22, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, paddingLeft: 14, paddingRight: 4 }}>
          <TextInput testID="message-input" accessibilityLabel={t('Message')} placeholder={t('Message')} placeholderTextColor={colors.muted} value={text} onChangeText={setText}
            multiline maxLength={MAX_MESSAGE} onFocus={() => panel === 'emoji' || panel === 'stickers' ? null : setPanel(null)}
            onKeyPress={(e) => {
              // Enter sends on the web (Shift+Enter for a new line).
              const ne = e.nativeEvent as { key: string; shiftKey?: boolean };
              if (Platform.OS === 'web' && ne.key === 'Enter' && !ne.shiftKey) { (e as unknown as { preventDefault: () => void }).preventDefault(); send(); }
            }}
            style={{ flex: 1, maxHeight: 120, minHeight: 42, paddingVertical: 10, fontSize: 16, color: colors.text }} />
          <Pressable testID="chat-emoji" accessibilityRole="button" accessibilityLabel={panel === 'emoji' ? t('Close emoji') : t('Emoji')} onPress={() => setPanel(panel === 'emoji' ? null : 'emoji')} style={[round(panel === 'emoji'), { width: 36, height: 36, marginBottom: 3 }]}>
            <Ionicons name={panel === 'emoji' ? 'happy' : 'happy-outline'} size={22} color={colors.accent} />
          </Pressable>
        </View>
        <Pressable testID="send-message" accessibilityRole="button" accessibilityLabel={t('Send')} onPress={send} disabled={!can}
          style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: can ? colors.accent : colors.raised, alignItems: 'center', justifyContent: 'center', marginBottom: 1 }}>
          <Ionicons name="arrow-up" size={22} color={can ? colors.accentText : colors.faint} />
        </Pressable>
      </View>
      {panel === 'tray' ? (
        <View style={{ flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.md, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
          <Tile testID="attach-photo" icon="image" label={t('Photo')} tint={colors.accent} onPress={onPhoto} />
          <Tile testID="attach-sticker" icon="sparkles" label={t('Sticker')} tint={colors.rival} onPress={() => setPanel('stickers')} />
        </View>
      ) : null}
      {panel === 'stickers' ? (
        <ScrollView testID="sticker-panel" style={{ maxHeight: 260 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, padding: space.sm, maxWidth: 720, alignSelf: 'center' }}>
          {STICKERS.map((s) => (
            <Pressable key={s.id} testID={`sticker-${s.id}`} accessibilityRole="button" accessibilityLabel={t('Send {name} sticker', { name: gameName(s.label) })} onPress={() => onSticker(s.id)}
              style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.92 : 1 }] })}>
              <Sticker id={s.id} size={84} />
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {panel === 'emoji' ? (
        <View testID="emoji-panel" style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', paddingHorizontal: space.sm, paddingBottom: space.md, maxWidth: 720, alignSelf: 'center' }}>
          {EMOJI.map((e) => (
            <Pressable key={e} accessibilityRole="button" accessibilityLabel={`Add ${e}`} onPress={() => setText(text + e)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 26 }}>{e}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Tile({ icon, label, tint, onPress, testID }: { icon: 'image' | 'sparkles'; label: string; tint: string; onPress: () => void; testID: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ alignItems: 'center', gap: 6, opacity: pressed ? 0.8 : 1 })}>
      <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: tint, alignItems: 'center', justifyContent: 'center',
        borderWidth: 1, borderColor: shade(tint, -0.15) }}>
        <Ionicons name={icon} size={26} color="#FFFFFF" />
      </View>
      <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

function MessageActions({ m, canReact, onClose, onReact }: { m: Message; canReact: boolean; onClose: () => void; onReact: (m: Message, emoji: string | null) => void }) {
  const [note, setNote] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [reporting, setReporting] = useState(false);
  const mineEmoji = m.reactions.find((r) => r.mine)?.emoji ?? null;
  const pick = (e: string) => onReact(m, e === mineEmoji ? null : e);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel={t('Close')} onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(5,8,20,0.45)', justifyContent: 'flex-end', alignItems: 'center' }}>
        <Pressable testID="message-actions" onPress={() => {}} style={{ width: '100%', maxWidth: 520, backgroundColor: colors.card, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, padding: 20, gap: 8 }}>
          {done ? (
            <>
              <Text testID="message-reported" style={{ color: colors.text, fontSize: 15 }}>{done}</Text>
              <Button title={t('Done')} onPress={onClose} />
            </>
          ) : (
            <>
              {canReact && !m.removed ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 6, borderRadius: 999, backgroundColor: colors.raised }}>
                  {REACTIONS.map((e, i) => (
                    <Pressable key={e} testID={`react-${i}`} accessibilityRole="button" accessibilityLabel={e === mineEmoji ? t('Remove {emoji}', { emoji: e }) : t('React {emoji}', { emoji: e })} accessibilityState={{ selected: e === mineEmoji }}
                      onPress={() => pick(e)} style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
                        backgroundColor: e === mineEmoji ? colors.accentSoft : 'transparent', transform: [{ scale: pressed ? 1.25 : 1 }] })}>
                      <Text style={{ fontSize: 28 }}>{e}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {!m.mine && !m.removed ? (
                reporting ? (
                  <>
                    <Field label={t('Anything we should know? (optional)')} value={note} onChangeText={setNote} maxLength={500} />
                    <Button testID="report-message" icon="flag-outline" kind="danger" title={t('Report message')} onPress={async () => {
                      const e = await reportMessage(m.id, note);
                      if (e) setError(e); else setDone(t("Thanks. We'll look at it. The pilot isn't told who reported them."));
                    }} />
                  </>
                ) : <Button testID="report-message-start" icon="flag-outline" kind="plain" title={t('Report')} onPress={() => setReporting(true)} />
              ) : null}
              <Button title={t('Cancel')} kind="plain" onPress={onClose} />
              <ErrorText>{error}</ErrorText>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function PhotoViewer({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable testID="photo-viewer" accessibilityRole="button" accessibilityLabel={t('Close photo')} onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' }}>
        <Image source={{ uri: url }} style={{ width: '100%', height: '85%' }} resizeMode="contain" />
        <View style={{ position: 'absolute', top: 48, right: 20, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="close" size={24} color="#FFFFFF" />
        </View>
      </Pressable>
    </Modal>
  );
}

/** A flight post shared into the chat: who posted it, its first photo, numbers and caption. Tap opens it. */
function SharedPostCard({ post, width }: { post: SharedPost | null; width: number }) {
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    if (post?.photo) postPhotoUrls([post.photo.path]).then((u) => setUrl(u[post.photo!.path])).catch(() => {});
  }, [post?.id]);
  if (!post) {
    return (
      <View testID="shared-post-unavailable" style={{ width, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Ionicons name="lock-closed" size={16} color={colors.muted} />
        <Text style={{ color: colors.muted, fontSize: 14, flex: 1 }}>{t("This post isn't available.")}</Text>
      </View>
    );
  }
  const ratio = post.photo?.w && post.photo?.h ? Math.min(1.91, Math.max(0.8, post.photo.w / post.photo.h)) : 1;
  const nm = post.km ? Math.round(post.km / 1.852) : null;
  return (
    <View testID="shared-post" style={{ width, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 }}>
        <Emblem emblem={emblemOrDefault(post.emblem, post.seed)} name={post.name} size={28} />
        <Text numberOfLines={1} style={{ flex: 1, fontWeight: '800', color: colors.text }}>{post.name}</Text>
      </View>
      {post.photo ? (url ? <Image source={{ uri: url }} style={{ width, height: width / ratio }} resizeMode="cover" /> : <View style={{ width, height: width / ratio, backgroundColor: colors.raised }} />) : null}
      <View style={{ padding: 10, gap: 4 }}>
        {nm !== null || post.hexes !== null ? (
          <Text style={{ fontWeight: '800', color: colors.text }}>{[nm !== null ? `${nm} NM` : null, post.hexes !== null ? tn(post.hexes, '{n} hex', '{n} hexes') : null].filter(Boolean).join(' · ')}</Text>
        ) : null}
        {post.caption ? <Text numberOfLines={3} style={{ color: colors.text, fontSize: 14, lineHeight: 19 }}>{post.caption}</Text> : null}
      </View>
    </View>
  );
}
