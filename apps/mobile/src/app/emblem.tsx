/** Design your emblem: shape, colour and symbol. Shown on boards, the ranked map and your share cards. */
import { EMBLEM_COLORS, EMBLEM_GLYPHS, EMBLEM_SHAPES, emblemOrDefault, type Emblem as EmblemT } from '@airspace/core';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Emblem from '../components/Emblem';
import { Button, Card, Column, ErrorText, H, Loading, P, Screen } from '../components/ui';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { colors, type } from '../theme';

const GLYPH_LABEL: Record<string, string> = { plane: 'Plane', star: 'Star', mountain: 'Peaks', bolt: 'Bolt', compass: 'Compass', wave: 'Waves', sun: 'Sun', feather: 'Feather', initials: 'Initials' };
const SHAPE_LABEL: Record<string, string> = { hex: 'Hex', circle: 'Round', shield: 'Shield', diamond: 'Diamond' };

export default function EmblemEditor() {
  const { session } = useSession();
  const [name, setName] = useState('');
  const [e, setE] = useState<EmblemT | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from('profiles').select('display_name, emblem').single().then(({ data }) => {
      setName(data?.display_name ?? '');
      setE(emblemOrDefault(data?.emblem, session?.user.id ?? 'me'));
    });
  }, [session]);

  const save = async () => {
    if (!e) return;
    setSaving(true); setError('');
    const { error: err } = await supabase.from('profiles').update({ emblem: e }).eq('id', session!.user.id);
    setSaving(false);
    if (err) setError(err.message); else (router.canGoBack() ? router.back() : router.replace('/profile'));
  };

  if (!e) return <Screen><Loading /></Screen>;
  const pick = (k: keyof EmblemT, v: string) => setE({ ...e, [k]: v } as EmblemT);
  const option = (on: boolean) => ({
    alignItems: 'center' as const, padding: 8, borderRadius: 14, borderWidth: 2,
    borderColor: on ? colors.accent : 'transparent', backgroundColor: on ? colors.accentSoft : 'transparent',
  });

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <Column>
          <View style={{ alignItems: 'center', paddingTop: 28, paddingBottom: 8 }}>
            <Emblem emblem={e} name={name} size={148} ring={colors.card} testID="emblem-preview" />
            <Text style={[type.title, { color: colors.text, marginTop: 12 }]}>{name}</Text>
            <P muted>Your emblem on boards, the ranked map and share cards.</P>
          </View>
          <Card>
            <H>Shape</H>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {EMBLEM_SHAPES.map((s) => (
                <Pressable key={s} accessibilityRole="button" accessibilityLabel={`${SHAPE_LABEL[s]} shape`} accessibilityState={{ selected: e.shape === s }} onPress={() => pick('shape', s)} style={option(e.shape === s)}>
                  <Emblem emblem={{ ...e, shape: s }} name={name} size={52} ring={colors.card} />
                  <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', marginTop: 2 }}>{SHAPE_LABEL[s]}</Text>
                </Pressable>
              ))}
            </View>
          </Card>
          <Card>
            <H>Colour</H>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {EMBLEM_COLORS.map((c, i) => (
                <Pressable key={c} accessibilityRole="button" accessibilityLabel={`Colour ${i + 1}`} accessibilityState={{ selected: e.color === c }} onPress={() => pick('color', c)}
                  style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c, borderWidth: 4, borderColor: e.color === c ? colors.text : colors.card }} />
              ))}
            </View>
          </Card>
          <Card>
            <H>Symbol</H>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {EMBLEM_GLYPHS.map((g) => (
                <Pressable key={g} accessibilityRole="button" accessibilityLabel={`${GLYPH_LABEL[g]} symbol`} accessibilityState={{ selected: e.glyph === g }} onPress={() => pick('glyph', g)} style={option(e.glyph === g)}>
                  <Emblem emblem={{ ...e, glyph: g }} name={name} size={52} ring={colors.card} />
                  <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', marginTop: 2 }}>{GLYPH_LABEL[g]}</Text>
                </Pressable>
              ))}
            </View>
          </Card>
          <View style={{ marginHorizontal: 16, marginTop: 8 }}>
            <ErrorText>{error}</ErrorText>
            <Button testID="emblem-save" title={saving ? 'Saving…' : 'Save emblem'} icon="checkmark-circle" onPress={save} disabled={saving} />
            <Button title="Cancel" kind="plain" onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} />
          </View>
        </Column>
      </ScrollView>
    </Screen>
  );
}
