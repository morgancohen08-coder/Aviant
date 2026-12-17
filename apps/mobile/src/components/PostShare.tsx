/**
 * Share a flight post: send it into one of your Aviant chats (friends you
 * follow both ways, and your groups), or hand its link to another app.
 * Either way the post opens only for pilots who may see it already.
 */
import { emblemOrDefault } from '@airspace/core';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { conversations, friends, openDirect } from '../lib/chat';
import { postLink, sharePostInChat, type Post } from '../lib/posts';
import { colors, radius, space } from '../theme';
import Emblem from './Emblem';
import { Button, ErrorText } from './ui';
import { t } from '../lib/i18n';

interface Target { key: string; name: string; seed: string | null; emblem: unknown; conv: string | null; group: boolean }

/** Native share sheet, the browser's share sheet, or a copied link. */
async function shareOut(link: string, text: string): Promise<'shared' | 'copied' | 'cancelled'> {
  if (Platform.OS !== 'web') {
    const r = await Share.share(Platform.OS === 'ios' ? { url: link, message: text } : { message: `${text} ${link}` });
    return r.action === Share.dismissedAction ? 'cancelled' : 'shared';
  }
  const nav = globalThis.navigator as Navigator | undefined;
  if (nav?.share) {
    try { await nav.share({ title: 'Aviant', text, url: link }); return 'shared'; } catch { /* cancelled or refused: copy instead */ }
  }
  await nav?.clipboard?.writeText(link);
  return 'copied';
}

export default function PostShare({ post, onClose }: { post: Post; onClose: () => void }) {
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [sent, setSent] = useState<Record<string, 'sending' | 'sent'>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([conversations(), friends()]).then(([convs, pals]) => {
      const open = convs.filter((c) => c.can_message);
      const direct = new Set(open.filter((c) => c.kind === 'direct').map((c) => c.seed));
      setTargets([
        ...open.map((c) => ({ key: c.id, name: c.kind === 'group' ? c.title : c.display_name ?? c.title, seed: c.seed, emblem: c.emblem, conv: c.id, group: c.kind === 'group' })),
        ...pals.filter((p) => !direct.has(p.seed)).map((p) => ({ key: p.seed, name: p.name, seed: p.seed, emblem: p.emblem, conv: null, group: false })),
      ]);
    }).catch((e) => { setTargets([]); setError((e as Error).message); });
  }, []);

  const send = async (t: Target) => {
    setSent((s) => ({ ...s, [t.key]: 'sending' })); setError('');
    try {
      const conv = t.conv ?? await openDirect(t.seed!);
      await sharePostInChat(conv, post.id);
      setSent((s) => ({ ...s, [t.key]: 'sent' }));
    } catch (e) {
      setSent((s) => { const n = { ...s }; delete n[t.key]; return n; });
      setError((e as Error).message);
    }
  };
  const out = async () => {
    setError('');
    try {
      const r = await shareOut(postLink(post.id), t('{name}\'s flight on Aviant', { name: post.display_name }));
      setNote(r === 'copied' ? t('Link copied.') : '');
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel={t('Close')} onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(5,8,20,0.55)', justifyContent: 'flex-end', alignItems: 'center' }}>
        <Pressable testID="post-share" onPress={() => {}} style={{ width: '100%', maxWidth: 520, maxHeight: '80%', backgroundColor: colors.card, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, padding: 20, gap: 6 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{t('Share')}</Text>
          {targets === null ? null : targets.length ? (
            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 2, paddingVertical: space.sm }}>
              {targets.map((tg) => (
                <View key={tg.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 6 }}>
                  {tg.group ? (
                    <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="people" size={20} color={colors.accent} />
                    </View>
                  ) : <Emblem emblem={emblemOrDefault(tg.emblem, tg.seed ?? tg.key)} name={tg.name} size={40} />}
                  <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, fontWeight: '600', color: colors.text }}>{tg.name}</Text>
                  <Pressable testID="share-send" accessibilityRole="button" accessibilityLabel={sent[tg.key] === 'sent' ? `Sent to ${tg.name}` : `Send to ${tg.name}`}
                    disabled={!!sent[tg.key]} onPress={() => send(tg)}
                    style={({ pressed }) => ({ paddingVertical: 8, paddingHorizontal: 16, minHeight: 36, borderRadius: radius.pill, justifyContent: 'center',
                      backgroundColor: sent[tg.key] === 'sent' ? colors.raised : colors.accent, opacity: pressed || sent[tg.key] === 'sending' ? 0.7 : 1 })}>
                    <Text style={{ fontWeight: '700', color: sent[tg.key] === 'sent' ? colors.muted : colors.accentText }}>{sent[tg.key] === 'sent' ? t('Sent') : t('Send')}</Text>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : <Text style={{ color: colors.muted, paddingVertical: space.sm }}>{t('No chats yet.')}</Text>}
          <Button testID="share-out" icon="share-outline" kind="plain" title={Platform.OS === 'web' ? t('Share link') : t('Share to other apps')} onPress={out} />
          {note ? <Text testID="share-note" style={{ color: colors.muted, textAlign: 'center' }}>{note}</Text> : null}
          <Button title={t('Done')} kind="plain" onPress={onClose} />
          <ErrorText>{error}</ErrorText>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
