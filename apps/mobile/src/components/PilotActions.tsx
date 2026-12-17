/**
 * Report or block a pilot, or report a club, from a board row (App Store guideline 1.2).
 * Reports go to the operator; blocks are private and only hide the pilot from your boards.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { setBlocked } from '../lib/blocks';
import { supabase } from '../lib/supabase';
import { colors, radius, type } from '../theme';
import { Button, ErrorText, Field, Icon } from './ui';
import { t } from '../lib/i18n';

export type Target = { kind: 'pilot'; seed: string; name: string } | { kind: 'club'; name: string };

export default function PilotActions({ target, onClose, onBlocked }: { target: Target | null; onClose: () => void; onBlocked?: () => void }) {
  const [note, setNote] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!target) return null;
  const close = () => { setNote(''); setDone(''); setError(''); onClose(); };
  const report = async (reason: 'name' | 'cheating' | 'other') => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('report_content', {
      p_kind: target.kind, p_ref: target.kind === 'pilot' ? target.seed : target.name, p_reason: reason, p_note: note || null,
    });
    setBusy(false);
    if (e) setError(e.message); else setDone(t("Thanks. We'll look at it. The pilot isn't told who reported them."));
  };
  const block = async () => {
    if (target.kind !== 'pilot') return;
    setBusy(true); setError('');
    const e = await setBlocked(target.seed, true);
    setBusy(false);
    if (e) setError(e); else { onBlocked?.(); setDone(t('{name} is blocked: you won\'t see each other on boards, in posts or in messages. Undo it in Settings › Blocked pilots.', { name: target.name })); }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <Pressable accessibilityLabel={t('Close')} onPress={close} style={{ flex: 1, backgroundColor: 'rgba(5,8,20,0.55)', justifyContent: 'flex-end', alignItems: 'center' }}>
        <Pressable testID="pilot-actions" onPress={() => {}} style={{
          width: '100%', maxWidth: 520, backgroundColor: colors.card, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, padding: 20, gap: 10,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Icon name={target.kind === 'club' ? 'shield' : 'person-circle'} color={colors.muted} />
            <Text style={[type.h, { color: colors.text, flex: 1 }]} numberOfLines={1}>{target.name}</Text>
          </View>
          {done ? (
            <>
              <Text testID="pilot-actions-done" style={{ color: colors.text, fontSize: 15 }}>{done}</Text>
              <Button title={t('Done')} onPress={close} />
            </>
          ) : (
            <>
              {target.kind === 'pilot' ? <Button testID="view-profile" icon="person-circle-outline" title={t('View profile')} onPress={() => { close(); router.push(`/pilot/${target.seed}`); }} /> : null}
              <Field label={t('Anything we should know? (optional)')} value={note} onChangeText={setNote} maxLength={500} />
              <Button testID="report-name" icon="flag-outline" kind="plain" title={target.kind === 'club' ? t('Report club name') : t('Report name or bio')} onPress={() => report('name')} disabled={busy} />
              {target.kind === 'pilot' ? <Button testID="report-cheating" icon="alert-circle-outline" kind="plain" title={t('Report suspected cheating')} onPress={() => report('cheating')} disabled={busy} /> : null}
              {target.kind === 'pilot' ? <Button testID="block-pilot" icon="eye-off-outline" kind="plain" title={t('Block')} onPress={block} disabled={busy} /> : null}
              <Button title={t('Cancel')} kind="plain" onPress={close} />
              <ErrorText>{error}</ErrorText>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
