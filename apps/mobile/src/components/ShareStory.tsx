/** A "Share" button that opens a preview of the story card and shares it as an image. */
import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { shareStory } from '../lib/shareStory';
import { colors, type } from '../theme';
import StoryCard, { STORY_STYLES, type Story, type StoryStyle } from './StoryCard';
import { heroGradient } from '../theme';
import { Button, ErrorText } from './ui';

export default function ShareStory({ story, label = 'Share', testID }: { story: Story | null; label?: string; testID?: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [style, setStyle] = useState<StoryStyle>('sky');
  const ref = useRef<never>(null);
  if (!story) return null;
  const share = async () => {
    setError(''); setNote('');
    try {
      const r = await shareStory(ref, `${story.kind}-${Date.now()}.png`);
      setNote(r === 'downloaded' ? 'Saved the image. Post it from your photos.' : r === 'unavailable' ? 'Sharing isn\'t available here.' : '');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      <Button testID={testID} title={label} kind="plain" icon="share-social" onPress={() => setOpen(true)} />
      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(5,8,20,0.82)', justifyContent: 'center' }}>
          <ScrollView contentContainerStyle={{ alignItems: 'center', paddingVertical: 24 }}>
            {/* A checkerboard behind the card shows where the clear style is see-through. */}
            <View style={{ borderRadius: 18, overflow: 'hidden', backgroundColor: style === 'clear' ? '#7A8194' : 'transparent' }}>
              {style === 'clear' ? <Checker /> : null}
              <View ref={ref} collapsable={false} testID="story-card" style={{ backgroundColor: 'transparent' }}>
                <StoryCard story={story} width={270} style={style} />
              </View>
            </View>
            <View testID="story-styles" style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              {STORY_STYLES.map((s) => {
                const sw = s.id === 'sky' ? heroGradient() : s.swatch;
                return (
                  <Pressable key={s.id} testID={`story-style-${s.id}`} accessibilityRole="button" accessibilityLabel={`${s.label} card style`} accessibilityState={{ selected: style === s.id }} onPress={() => setStyle(s.id)} style={{ alignItems: 'center', gap: 4 }}>
                    <View style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 3, borderColor: style === s.id ? '#FFFFFF' : 'rgba(255,255,255,0.25)', overflow: 'hidden', backgroundColor: sw[0] ?? 'transparent' }}>
                      {sw.length > 1 ? <View style={{ position: 'absolute', right: 0, bottom: 0, width: 22, height: 44, backgroundColor: sw[sw.length - 1] }} /> : null}
                      {s.id === 'clear' ? <Checker small /> : null}
                    </View>
                    <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: style === s.id ? '800' : '600' }}>{s.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={{ width: 300, marginTop: 12 }}>
              <Button testID="story-share" title="Share image" icon="share-outline" onPress={share} />
              <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={{ padding: 14, alignItems: 'center' }}>
                <Text style={[type.h, { color: '#FFFFFF' }]}>Close</Text>
              </Pressable>
              {note ? <Text style={{ color: '#FFFFFF', textAlign: 'center' }}>{note}</Text> : null}
              <ErrorText>{error}</ErrorText>
              <Text style={{ color: colors.muted, textAlign: 'center', fontSize: 12, marginTop: 4 }}>{style === 'clear' ? 'Clear has a see-through background: lay it over your own photo. ' : ''}Shows your hexes and numbers only: no route, times or registration.</Text>
            </View>
          </ScrollView>
        </View>
      </Modal>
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
