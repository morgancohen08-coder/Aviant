/** A "Share" button that opens a preview of the story card and shares it as an image. */
import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { shareStory } from '../lib/shareStory';
import { colors, type } from '../theme';
import StoryCard, { type Story } from './StoryCard';
import { Button, ErrorText } from './ui';

export default function ShareStory({ story, label = 'Share', testID }: { story: Story | null; label?: string; testID?: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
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
            <View ref={ref} collapsable={false} testID="story-card" style={{ borderRadius: 18, overflow: 'hidden' }}>
              <StoryCard story={story} width={270} />
            </View>
            <View style={{ width: 300, marginTop: 12 }}>
              <Button testID="story-share" title="Share image" icon="share-outline" onPress={share} />
              <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={{ padding: 14, alignItems: 'center' }}>
                <Text style={[type.h, { color: '#FFFFFF' }]}>Close</Text>
              </Pressable>
              {note ? <Text style={{ color: '#FFFFFF', textAlign: 'center' }}>{note}</Text> : null}
              <ErrorText>{error}</ErrorText>
              <Text style={{ color: colors.muted, textAlign: 'center', fontSize: 12, marginTop: 4 }}>Shows your hexes and numbers only: no route, times or registration.</Text>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}
