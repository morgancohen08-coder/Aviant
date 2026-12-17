/**
 * A t('Share') button that opens a preview of the story card and shares it as an
 * image. `compact` is a small round icon button for a row (an achievement, a
 * flight); `load` builds the card only when the button is pressed.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Switch, Text, useWindowDimensions, View } from 'react-native';
import { shareStory } from '../lib/shareStory';
import { colors, type } from '../theme';
import StoryCard, { STORY_STYLES, type Story, type StoryStyle } from './StoryCard';
import { heroGradient } from '../theme';
import { Button, ErrorText } from './ui';
import { t } from '../lib/i18n';

export default function ShareStory({ story: given, load, label = t('Share'), testID, compact }: {
  story?: Story | null; load?: () => Promise<Story>; label?: string; testID?: string; compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // The preview shrinks on short screens so the Share button stays in view (the image is always 1080×1920).
  const { height: winH } = useWindowDimensions();
  const cardW = Math.max(180, Math.min(270, Math.round(((winH - 380) * 9) / 16)));
  const [loaded, setLoaded] = useState<Story | null>(null);
  const [busy, setBusy] = useState(false);
  const story = given ?? loaded;
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [style, setStyle] = useState<StoryStyle>('sky');
  const [showRoute, setShowRoute] = useState(true);
  const ref = useRef<never>(null);
  if (!story && !load) return null;
  const start = async () => {
    setError(''); setNote('');
    if (!story && load) {
      setBusy(true);
      try { setLoaded(await load()); } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); return; }
      setBusy(false);
    }
    setOpen(true);
  };
  const share = async () => {
    setError(''); setNote('');
    try {
      const r = await shareStory(ref, `${story!.kind}-${Date.now()}.png`);
      setNote(r === 'downloaded' ? t('Saved the image. Post it from your photos.') : r === 'unavailable' ? t("Sharing isn't available here.") : '');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      {compact ? (
        <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={start} disabled={busy} hitSlop={8}
          style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentSoft, opacity: busy ? 0.5 : pressed ? 0.7 : 1, transform: [{ scale: pressed ? 0.92 : 1 }] })}>
          <Ionicons name="share-outline" size={18} color={colors.accent} />
        </Pressable>
      ) : <Button testID={testID} title={label} kind="plain" icon="share-social" onPress={start} />}
      {compact && error && !open ? <ErrorText>{error}</ErrorText> : null}
      {story ? <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(5,8,20,0.94)', justifyContent: 'center' }}>
          <ScrollView contentContainerStyle={{ alignItems: 'center', paddingVertical: 24 }}>
            {/* A checkerboard behind the card shows where the clear style is see-through. */}
            <View style={{ borderRadius: 18, overflow: 'hidden', backgroundColor: style === 'clear' ? '#7A8194' : 'transparent' }}>
              {style === 'clear' ? <Checker /> : null}
              <View ref={ref} collapsable={false} testID="story-card" style={{ backgroundColor: 'transparent' }}>
                <StoryCard story={story} width={cardW} style={style} showRoute={showRoute} />
              </View>
            </View>
            <View testID="story-styles" style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              {STORY_STYLES.map((s) => {
                const sw = s.id === 'sky' ? heroGradient() : s.swatch;
                return (
                  <Pressable key={s.id} testID={`story-style-${s.id}`} accessibilityRole="button" accessibilityLabel={t('{name} card style', { name: t(s.label) })} accessibilityState={{ selected: style === s.id }} onPress={() => setStyle(s.id)} style={{ alignItems: 'center', gap: 4 }}>
                    <View style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 3, borderColor: style === s.id ? '#FFFFFF' : 'rgba(255,255,255,0.25)', overflow: 'hidden', backgroundColor: sw[0] ?? 'transparent' }}>
                      {sw.length > 1 ? <View style={{ position: 'absolute', right: 0, bottom: 0, width: 22, height: 44, backgroundColor: sw[sw.length - 1] }} /> : null}
                      {s.id === 'clear' ? <Checker small /> : null}
                    </View>
                    <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: style === s.id ? '800' : '600' }}>{t(s.label)}</Text>
                  </Pressable>
                );
              })}
            </View>
            {story.route?.length ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 300, marginTop: 14 }}>
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>{t('Show route')}</Text>
                <Switch testID="story-route" accessibilityLabel={t('Show route')} value={showRoute} onValueChange={setShowRoute} />
              </View>
            ) : null}
            <View style={{ width: 300, marginTop: 12 }}>
              <Button testID="story-share" title={t('Share image')} icon="share-outline" onPress={share} />
              <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={{ padding: 14, alignItems: 'center' }}>
                <Text style={[type.h, { color: '#FFFFFF' }]}>{t('Close')}</Text>
              </Pressable>
              {note ? <Text style={{ color: '#FFFFFF', textAlign: 'center' }}>{note}</Text> : null}
              <ErrorText>{error}</ErrorText>
              <Text style={{ color: colors.muted, textAlign: 'center', fontSize: 12, marginTop: 4 }}>{style === 'clear' ? t('Clear has a see-through background: lay it over your own photo.') + ' ' : ''}{story.route?.length && showRoute ? t('Shows the route shape and your numbers, with no map, place names, times or registration.') : t('Shows your hexes and numbers only: no route, times or registration.')}</Text>
            </View>
          </ScrollView>
        </View>
      </Modal> : null}
    </>
  );
}

/** Grey checkerboard, the usual sign for "see-through". */
function Checker({ small }: { small?: boolean }) {
  const n = small ? 4 : 12, rows = small ? 4 : 21, size = small ? 11 : 22.5;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', flexWrap: 'wrap' }}>
      {Array.from({ length: n * rows }, (_, i) => (
        <View key={i} style={{ width: size, height: size, backgroundColor: (Math.floor(i / n) + (i % n)) % 2 ? '#9AA1B2' : '#6B7285' }} />
      ))}
    </View>
  );
}
