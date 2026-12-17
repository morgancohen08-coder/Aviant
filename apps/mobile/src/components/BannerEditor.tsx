/**
 * Edit your banner in one place (Morgan): a pop-up over the blurred profile
 * with a live preview at the top, then every design and every colour as small
 * banners to tap. Nothing changes until Save. Locked ones show a lock and what
 * unlocks them, and can't be picked (the server checks too).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLOURS, FRAMES } from '@airspace/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, space, type } from '../theme';
import Banner from './Banner';
import { Veil } from './Sheet';
import { Button, ErrorText, Icon } from './ui';
import { t, tMaybe } from '../lib/i18n';

export interface BannerChoice { frame: string | null; colour: string | null }

export default function BannerEditor({ open, value, unlocked, hint, onClose, onSave, preview }: {
  open: boolean;
  value: BannerChoice;
  unlocked: Set<string>;
  /** Which milestone opens a locked item, for its label. */
  hint: (milestone: string) => string | undefined;
  onClose: () => void;
  /** Saves; resolves to an error message, or null when saved. */
  onSave: (next: BannerChoice) => Promise<string | null>;
  /** What sits on the banner (your emblem), so the preview looks like the real thing. */
  preview: ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // Start from what's worn each time it opens (not on every parent render, which would undo picks).
  const worn = useRef(value);
  worn.current = value;
  useEffect(() => { if (open) { setDraft(worn.current); setError(''); } }, [open]);
  const cardWidth = Math.min(width - 24, 560);
  const tile = (cardWidth - space.lg * 2 - space.sm) / 2;
  const save = async () => {
    setSaving(true);
    const e = await onSave(draft);
    setSaving(false);
    if (e) setError(e); else onClose();
  };
  const designs = [{ id: null, label: t('Plain'), milestone: 'free' }, ...[...FRAMES].sort((a, b) => Number(!unlocked.has(a.id)) - Number(!unlocked.has(b.id)))];
  const colours = [{ id: null, label: draft.frame ? t("Design's own") : t('Default'), milestone: 'free' }, ...[...COLOURS].sort((a, b) => Number(!unlocked.has(a.id)) - Number(!unlocked.has(b.id)))];
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1 }}>
        <Veil testID="banner-editor-veil" onPress={onClose} />
        <View testID="banner-editor" style={{
          position: 'absolute', top: insets.top + 24, bottom: insets.bottom + 14, left: (width - cardWidth) / 2, right: (width - cardWidth) / 2,
          backgroundColor: colors.bg, borderRadius: 28, overflow: 'hidden',
          shadowColor: '#0B1430', shadowOpacity: 0.25, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 16,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm }}>
            <Text style={[type.h, { color: colors.text, flex: 1, fontWeight: '800' }]} accessibilityRole="header">{t('Banner')}</Text>
            <Pressable testID="banner-editor-close" accessibilityRole="button" accessibilityLabel={t('Close')} onPress={onClose} hitSlop={12} style={{ padding: 8 }}>
              <Ionicons name="close-circle" size={28} color={colors.muted} />
            </Pressable>
          </View>
          {/* The preview stays put while the choices scroll under it. */}
          <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
            <Banner testID="banner-preview" frame={draft.frame} colour={draft.colour}>{preview}</Banner>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}>
            <Text style={[type.h, { color: colors.text, marginBottom: space.sm }]}>{t('Design')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {designs.map((d) => (
                <Choice key={d.id ?? 'plain'} testID={`banner-design-${d.id ?? 'plain'}`} label={tMaybe(d.label)} width={tile}
                  on={draft.frame === d.id} locked={!!d.id && !unlocked.has(d.id)} hint={hint(d.milestone)}
                  onPress={() => setDraft({ ...draft, frame: d.id })}>
                  <Banner frame={d.id} colour={draft.colour} height={tile * 0.42}>{null}</Banner>
                </Choice>
              ))}
            </View>
            <Text style={[type.h, { color: colors.text, marginTop: space.lg, marginBottom: space.sm }]}>{t('Colour')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {colours.map((c) => (
                <Choice key={c.id ?? 'own'} testID={`banner-colour-${c.id ?? 'own'}`} label={tMaybe(c.label)} width={tile}
                  on={draft.colour === c.id} locked={!!c.id && !unlocked.has(c.id)} hint={hint(c.milestone)}
                  onPress={() => setDraft({ ...draft, colour: c.id })}>
                  <Banner frame={draft.frame} colour={c.id} height={tile * 0.42}>{null}</Banner>
                </Choice>
              ))}
            </View>
          </ScrollView>
          <View style={{ padding: space.lg, paddingTop: space.sm, borderTopWidth: 1, borderColor: colors.line }}>
            <ErrorText>{error}</ErrorText>
            <Button testID="banner-save" title={saving ? t('Saving…') : t('Save')} icon="checkmark" disabled={saving} onPress={save} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** One small banner to tap, with its name under it; a ring when chosen, a lock when not yet earned. */
function Choice({ label, on, locked, hint, onPress, children, width, testID }: {
  label: string; on: boolean; locked: boolean; hint?: string; onPress: () => void; children: ReactNode; width: number; testID: string;
}) {
  return (
    <Pressable testID={testID} accessibilityRole="button" disabled={locked} onPress={onPress}
      accessibilityLabel={locked ? (hint ? t('{label} (locked, unlocks with {hint})', { label, hint }) : t('{label} (locked)', { label })) : label}
      accessibilityState={{ selected: on, disabled: locked }} aria-selected={on}
      style={{ width, padding: 4, borderRadius: radius.card - 4, borderWidth: 2.5, borderColor: on ? colors.accent : 'transparent', opacity: locked ? 0.5 : 1 }}>
      <View pointerEvents="none">{children}</View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6, paddingHorizontal: 2 }}>
        {locked ? <Icon name="lock-closed" size={12} color={colors.muted} /> : null}
        <Text numberOfLines={1} style={{ flexShrink: 1, fontWeight: '700', fontSize: 13, color: on ? colors.accent : colors.text }}>{label}</Text>
        {on ? <View style={{ marginLeft: 'auto' }}><Icon name="checkmark-circle" size={16} color={colors.accent} /></View> : null}
      </View>
    </Pressable>
  );
}
