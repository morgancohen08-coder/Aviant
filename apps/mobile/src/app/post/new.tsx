/**
 * New post: pick one of your scored flights (unless it came with one), add up
 * to 4 photos and a caption, choose whether the route shows, and post.
 * With ?edit=<post id> it edits the caption and map switch of a post.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { Button, Card, Column, ErrorText, Field, Icon, Loading, P, Screen, Section, TopBar } from '../../components/ui';
import { aloft, loadPosts, MAX_CAPTION, MAX_PHOTOS, pickPhotos, publishPost, shrinkPhoto, type ReadyPhoto } from '../../lib/posts';
import { supabase } from '../../lib/supabase';
import { colors, space, type } from '../../theme';

interface Postable { id: string; day: string | null; airborne_km: number | null; airborne_sec: number | null; hexes: number | null }

export default function NewPost() {
  const params = useLocalSearchParams<{ flight?: string; edit?: string }>();
  const [flight, setFlight] = useState<string | null>(params.flight ?? null);
  const [choices, setChoices] = useState<Postable[] | null>(null);
  const [photos, setPhotos] = useState<ReadyPhoto[]>([]);
  const [caption, setCaption] = useState('');
  const [showMap, setShowMap] = useState(true);
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(!params.edit);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feed'));

  useEffect(() => {
    if (params.edit) {
      loadPosts({ post: params.edit }).then(([p]) => {
        if (p) { setCaption(p.caption); setShowMap(p.show_map); } else setError('We couldn\'t find that post.');
        setLoaded(true);
      }).catch((e) => { setError((e as Error).message); setLoaded(true); });
    } else if (!params.flight) {
      supabase.rpc('postable_flights').then(({ data, error: e }) => { if (e) setError(e.message); setChoices((data as Postable[] | null) ?? []); });
    }
  }, [params.edit, params.flight]);

  const addPhotos = async () => {
    setError('');
    const picked = await pickPhotos(MAX_PHOTOS - photos.length).catch((e) => { setError((e as Error).message); return null; });
    if (!picked?.length) return;
    setPreparing(true);
    try {
      const ready: ReadyPhoto[] = [];
      for (const a of picked) ready.push(await shrinkPhoto(a));
      setPhotos((p) => [...p, ...ready].slice(0, MAX_PHOTOS));
    } catch (e) { setError((e as Error).message); }
    setPreparing(false);
  };

  const post = async () => {
    if (!flight) return;
    setError(''); setBusy(photos.length ? `Uploading photo 1 of ${photos.length}…` : 'Posting…');
    try {
      const id = await publishPost(flight, caption, showMap, photos, (n) => setBusy(n < photos.length ? `Uploading photo ${n + 1} of ${photos.length}…` : 'Posting…'));
      router.replace(`/post/${id}`);
    } catch (e) { setError((e as Error).message); setBusy(''); }
  };
  const save = async () => {
    setError(''); setBusy('Saving…');
    const { error: e } = await supabase.rpc('edit_post', { p_post: params.edit, p_caption: caption.trim(), p_show_map: showMap });
    setBusy('');
    if (e) setError(e.message); else back();
  };

  if (!loaded) return <Screen><TopBar title="Edit post" onBack={back} /><Loading /></Screen>;

  // Step 1: which flight.
  if (!params.edit && !flight) {
    return (
      <Screen>
        <TopBar title="New post" onBack={back} />
        <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
          <Column>
            <Section title="Pick a flight">
              {!choices ? <Loading /> : choices.length === 0 ? <Card><P muted>No scored flights to post yet.</P></Card> : choices.map((c) => (
                <Pressable key={c.id} testID="pick-flight" accessibilityRole="button" accessibilityLabel={`Flight on ${c.day}`} onPress={() => setFlight(c.id)}>
                  <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                    <Icon name="airplane" color={colors.accent} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{c.day}</Text>
                      <Text style={[type.small, { color: colors.muted }]}>
                        {[c.airborne_km ? `${Math.round(c.airborne_km / 1.852)} NM` : '', aloft(c.airborne_sec), c.hexes !== null ? `${c.hexes} hexes` : ''].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    <Icon name="chevron-forward" color={colors.muted} />
                  </Card>
                </Pressable>
              ))}
            </Section>
            <View style={{ marginHorizontal: space.lg }}><ErrorText>{error}</ErrorText></View>
          </Column>
        </ScrollView>
      </Screen>
    );
  }

  const tile = { width: 76, height: 76, borderRadius: 14 };
  return (
    <Screen>
      <TopBar title={params.edit ? 'Edit post' : 'New post'} onBack={back} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          {!params.edit ? (
            <Card>
              <Text style={[type.small, { color: colors.muted, fontWeight: '600', marginBottom: space.sm }]}>Photos ({photos.length}/{MAX_PHOTOS})</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {photos.map((p, i) => (
                  <View key={p.uri + i}>
                    <Image testID="compose-photo" source={{ uri: p.uri }} style={tile} />
                    <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} hitSlop={8} onPress={() => setPhotos((x) => x.filter((_, j) => j !== i))}
                      style={{ position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="close" size={16} color={colors.card} />
                    </Pressable>
                  </View>
                ))}
                {photos.length < MAX_PHOTOS ? (
                  <Pressable testID="add-photos" accessibilityRole="button" accessibilityLabel="Add photos" onPress={addPhotos} disabled={preparing}
                    style={[tile, { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised }]}>
                    {preparing ? <ActivityIndicator color={colors.accent} /> : <Icon name="add" size={28} color={colors.accent} />}
                  </Pressable>
                ) : null}
              </View>
            </Card>
          ) : null}
          <Card>
            <Field testID="caption" label="Caption" value={caption} onChangeText={setCaption} maxLength={MAX_CAPTION} multiline
              style={{ minHeight: 96, textAlignVertical: 'top', borderWidth: 1.5, borderColor: colors.line, borderRadius: 14, padding: 14, fontSize: 16, color: colors.text, backgroundColor: colors.raised }} />
            <Text style={[type.small, { color: colors.muted, textAlign: 'right', marginTop: -space.sm }]}>{caption.length}/{MAX_CAPTION}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.md, gap: space.md }}>
              <Text style={{ fontSize: 16, color: colors.text, flex: 1 }}>Show route and airports</Text>
              <Switch testID="show-map" accessibilityLabel="Show route and airports" value={showMap} onValueChange={setShowMap} />
            </View>
          </Card>
          <View style={{ marginHorizontal: space.lg, marginTop: space.md }}>
            {params.edit
              ? <Button testID="save-post" icon="checkmark" title={busy || 'Save'} onPress={save} disabled={!!busy} />
              : <Button testID="publish-post" icon="paper-plane" title={busy || 'Post'} onPress={post} disabled={!!busy || preparing} />}
            <ErrorText>{error}</ErrorText>
          </View>
        </Column>
      </ScrollView>
    </Screen>
  );
}
