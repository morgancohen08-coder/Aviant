/**
 * The pieces of a post that both New post and the flight reveal use: picking
 * and shrinking photos, the photo tiles, and the caption box.
 */
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, TextInput, View } from 'react-native';
import { Icon } from './ui';
import { MAX_CAPTION, MAX_PHOTOS, pickPhotos, shrinkPhoto, type ReadyPhoto } from '../lib/posts';
import { colors, space, type } from '../theme';
import { t } from '../lib/i18n';

/** Photos picked so far, and a way to add more (picked and shrunk on the phone). */
export function usePostPhotos(onError: (message: string) => void) {
  const [photos, setPhotos] = useState<ReadyPhoto[]>([]);
  const [preparing, setPreparing] = useState(false);
  const add = async () => {
    onError('');
    const picked = await pickPhotos(MAX_PHOTOS - photos.length).catch((e) => { onError((e as Error).message); return null; });
    if (!picked?.length) return;
    setPreparing(true);
    try {
      const ready: ReadyPhoto[] = [];
      for (const a of picked) ready.push(await shrinkPhoto(a));
      setPhotos((p) => [...p, ...ready].slice(0, MAX_PHOTOS));
    } catch (e) { onError((e as Error).message); }
    setPreparing(false);
  };
  const remove = (i: number) => setPhotos((x) => x.filter((_, j) => j !== i));
  return { photos, preparing, add, remove };
}

export function PhotoTiles({ photos, preparing, onAdd, onRemove, size = 76 }: {
  photos: ReadyPhoto[]; preparing: boolean; onAdd: () => void; onRemove: (i: number) => void; size?: number;
}) {
  const tile = { width: size, height: size, borderRadius: 14 };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: 6 }}>
      {photos.map((p, i) => (
        <View key={p.uri + i}>
          <Image testID="compose-photo" source={{ uri: p.uri }} style={tile} />
          <Pressable accessibilityRole="button" accessibilityLabel={t('Remove photo {n}', { n: i + 1 })} hitSlop={8} onPress={() => onRemove(i)}
            style={{ position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="close" size={16} color={colors.card} />
          </Pressable>
        </View>
      ))}
      {photos.length < MAX_PHOTOS ? (
        <Pressable testID="add-photos" accessibilityRole="button" accessibilityLabel={t('Add photos')} onPress={onAdd} disabled={preparing}
          style={[tile, { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised }]}>
          {preparing ? <ActivityIndicator color={colors.accent} /> : <Icon name="add" size={28} color={colors.accent} />}
        </Pressable>
      ) : null}
    </View>
  );
}

export function CaptionBox({ value, onChange, minHeight = 96, autoFocus }: { value: string; onChange: (v: string) => void; minHeight?: number; autoFocus?: boolean }) {
  return (
    <View>
      <TextInput testID="caption" accessibilityLabel={t('Caption')} placeholder={t('Caption')} placeholderTextColor={colors.muted}
        value={value} onChangeText={onChange} maxLength={MAX_CAPTION} multiline autoFocus={autoFocus}
        style={{ minHeight, textAlignVertical: 'top', borderWidth: 1.5, borderColor: colors.line, borderRadius: 14, padding: 14, fontSize: 16, color: colors.text, backgroundColor: colors.raised }} />
      {value.length > MAX_CAPTION - 100 ? (
        <Text style={[type.small, { color: colors.muted, textAlign: 'right', marginTop: 4 }]}>{value.length}/{MAX_CAPTION}</Text>
      ) : null}
    </View>
  );
}
