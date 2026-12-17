/**
 * A post's comment section: everyone who may see the post can read and write
 * comments (500 characters, the same word filter as messages). Your own
 * comments, and every comment on your own post, can be deleted; anyone
 * else's can be reported.
 */
import { emblemOrDefault } from '@airspace/core';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Modal, Pressable, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { addComment, ago, deleteComment, loadComments, MAX_COMMENT, reportComment, type PostComment } from '../lib/posts';
import { colors, radius, space, type } from '../theme';
import Emblem from './Emblem';
import { Button, ErrorText, Field } from './ui';
import { t } from '../lib/i18n';

export interface CommentsHandle { focus: () => void }

const Comments = forwardRef<CommentsHandle, { postId: string; onCount?: (n: number) => void }>(function Comments({ postId, onCount }, ref) {
  const [list, setList] = useState<PostComment[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<PostComment | null>(null);
  const input = useRef<TextInputInstance>(null);
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), []);

  const load = useCallback(async () => {
    try { const c = await loadComments(postId); setList(c); onCount?.(c.length); } catch (e) { setList([]); setError((e as Error).message); }
  }, [postId]);
  useEffect(() => { load(); }, [load]);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true); setError('');
    try { await addComment(postId, body); setText(''); await load(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  return (
    <View testID="comments" style={{ marginHorizontal: space.lg, marginTop: space.lg, padding: space.md, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
      <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text, marginBottom: space.sm }}>{t('Comments')}</Text>
      {list === null ? null : list.length ? list.map((c) => (
        <View key={c.id} testID="comment" style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.sm }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${c.name}'s profile`} onPress={() => router.push(`/pilot/${c.seed}`)}>
            <Emblem emblem={emblemOrDefault(c.emblem, c.seed)} name={c.name} size={32} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }}>
              <Text style={{ fontWeight: '800' }}>{c.name} </Text>
              <Text testID="comment-body">{c.body}</Text>
            </Text>
            <Text style={[type.small, { color: colors.muted }]}>{ago(c.at)}</Text>
          </View>
          <Pressable testID="comment-menu" accessibilityRole="button" accessibilityLabel={t('Comment options')} onPress={() => setPicked(c)} style={{ padding: 10, margin: -6 }}>
            <Ionicons name="ellipsis-horizontal" size={16} color={colors.muted} />
          </Pressable>
        </View>
      )) : <Text style={{ color: colors.muted, paddingVertical: space.sm }}>{t('No comments yet.')}</Text>}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, marginTop: space.sm }}>
        <TextInput ref={input} testID="comment-input" accessibilityLabel={t('Add a comment')} placeholder={t('Add a comment')} placeholderTextColor={colors.muted}
          value={text} onChangeText={setText} maxLength={MAX_COMMENT} multiline onSubmitEditing={send} blurOnSubmit
          style={{ flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1.5, borderColor: colors.line, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, color: colors.text, backgroundColor: colors.raised }} />
        <Pressable testID="comment-send" accessibilityRole="button" accessibilityLabel={t('Post comment')} disabled={!text.trim() || busy} onPress={send}
          style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent, opacity: !text.trim() || busy ? 0.45 : pressed ? 0.8 : 1 })}>
          <Ionicons name="arrow-up" size={22} color={colors.accentText} />
        </Pressable>
      </View>
      <ErrorText>{error}</ErrorText>
      {picked ? <CommentActions c={picked} onClose={() => setPicked(null)} onDeleted={() => { setPicked(null); load(); }} /> : null}
    </View>
  );
});
export default Comments;

function CommentActions({ c, onClose, onDeleted }: { c: PostComment; onClose: () => void; onDeleted: () => void }) {
  const [note, setNote] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel={t('Close')} onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(5,8,20,0.55)', justifyContent: 'flex-end', alignItems: 'center' }}>
        <Pressable testID="comment-actions" onPress={() => {}} style={{ width: '100%', maxWidth: 520, backgroundColor: colors.card, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, padding: 20, gap: 10 }}>
          {done ? (
            <>
              <Text testID="comment-reported" style={{ color: colors.text, fontSize: 15 }}>{done}</Text>
              <Button title={t('Done')} onPress={onClose} />
            </>
          ) : (
            <>
              {c.can_delete ? (confirm
                ? <Button testID="confirm-delete-comment" icon="trash" kind="danger" title={t('Delete for good')}
                    onPress={() => deleteComment(c.id).then(onDeleted, (e) => setError((e as Error).message))} />
                : <Button testID="delete-comment" icon="trash-outline" kind="danger" title={t('Delete comment')} onPress={() => setConfirm(true)} />) : null}
              {!c.mine ? (
                <>
                  <Field label={t('Anything we should know? (optional)')} value={note} onChangeText={setNote} maxLength={500} />
                  <Button testID="report-comment" icon="flag-outline" kind="plain" title={t('Report comment')} onPress={async () => {
                    const e = await reportComment(c.id, note);
                    if (e) setError(e); else setDone(t("Thanks. We'll look at it. The pilot isn't told who reported them."));
                  }} />
                </>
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
