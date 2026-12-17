/**
 * New post: pick one of your scored flights (unless it came with one), add up
 * to 4 photos and a caption, choose whether the route shows, and post.
 * With ?edit=<post id> it edits the caption and map switch of a post.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { CaptionBox, PhotoTiles, usePostPhotos } from '../../components/PostCompose';
import { Button, Card, Column, ErrorText, Icon, Loading, P, Screen, Section, TopBar } from '../../components/ui';
import { aloft, loadPosts, MAX_PHOTOS, publishPost } from '../../lib/posts';
import { supabase } from '../../lib/supabase';
import { colors, space, type } from '../../theme';
import { t, tn } from '../../lib/i18n';

interface Postable { id: string; day: string | null; airborne_km: number | null; airborne_sec: number | null; hexes: number | null }

export default function NewPost() {
  const params = useLocalSearchParams<{ flight?: string; edit?: string }>();
  const [flight, setFlight] = useState<string | null>(params.flight ?? null);
  const [choices, setChoices] = useState<Postable[] | null>(null);
  const [caption, setCaption] = useState('');
  const [showMap, setShowMap] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const { photos, preparing, add: addPhotos, remove: removePhoto } = usePostPhotos(setError);
  const [loaded, setLoaded] = useState(!params.edit);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feed'));

  useEffect(() => {
    if (params.edit) {
      loadPosts({ post: params.edit }).then(([p]) => {
        if (p) { setCaption(p.caption); setShowMap(p.show_map); } else setError(t("We couldn't find that post."));
        setLoaded(true);
      }).catch((e) => { setError((e as Error).message); setLoaded(true); });
    } else if (!params.flight) {
      supabase.rpc('postable_flights').then(({ data, error: e }) => { if (e) setError(e.message); setChoices((data as Postable[] | null) ?? []); });
    }
  }, [params.edit, params.flight]);

  const post = async () => {
    if (!flight) return;
    setError(''); setBusy(photos.length ? t('Uploading photo {k} of {n}…', { k: 1, n: photos.length }) : t('Posting…'));
    try {
      const id = await publishPost(flight, caption, showMap, photos, (n) => setBusy(n < photos.length ? t('Uploading photo {k} of {n}…', { k: n + 1, n: photos.length }) : t('Posting…')));
      router.replace(`/post/${id}`);
    } catch (e) { setError((e as Error).message); setBusy(''); }
  };
  const save = async () => {
    setError(''); setBusy(t('Saving…'));
    const { error: e } = await supabase.rpc('edit_post', { p_post: params.edit, p_caption: caption.trim(), p_show_map: showMap });
    setBusy('');
    if (e) setError(e.message); else back();
  };

  if (!loaded) return <Screen><TopBar title={t('Edit post')} onBack={back} /><Loading /></Screen>;

  // Step 1: which flight.
  if (!params.edit && !flight) {
    return (
      <Screen>
        <TopBar title={t('New post')} onBack={back} />
        <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
          <Column>
            <Section title={t('Pick a flight')}>
              {!choices ? <Loading /> : choices.length === 0 ? <Card><P muted>{t('No scored flights to post yet.')}</P></Card> : choices.map((c) => (
                <Pressable key={c.id} testID="pick-flight" accessibilityRole="button" accessibilityLabel={`Flight on ${c.day}`} onPress={() => setFlight(c.id)}>
                  <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                    <Icon name="airplane" color={colors.accent} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{c.day}</Text>
                      <Text style={[type.small, { color: colors.muted }]}>
                        {[c.airborne_km ? `${Math.round(c.airborne_km / 1.852)} NM` : '', aloft(c.airborne_sec), c.hexes !== null ? tn(c.hexes, '{n} hex', '{n} hexes') : ''].filter(Boolean).join(' · ')}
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

  return (
    <Screen>
      <TopBar title={params.edit ? t('Edit post') : t('New post')} onBack={back} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          {!params.edit ? (
            <Card>
              <Text style={[type.small, { color: colors.muted, fontWeight: '600', marginBottom: space.sm }]}>Photos ({photos.length}/{MAX_PHOTOS})</Text>
              <PhotoTiles photos={photos} preparing={preparing} onAdd={addPhotos} onRemove={removePhoto} />
            </Card>
          ) : null}
          <Card>
            <CaptionBox value={caption} onChange={setCaption} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.md, gap: space.md }}>
              <Text style={{ fontSize: 16, color: colors.text, flex: 1 }}>{t('Show route and airports')}</Text>
              <Switch testID="show-map" accessibilityLabel={t('Show route and airports')} value={showMap} onValueChange={setShowMap} />
            </View>
          </Card>
          <View style={{ marginHorizontal: space.lg, marginTop: space.md }}>
            {params.edit
              ? <Button testID="save-post" icon="checkmark" title={busy || t('Save')} onPress={save} disabled={!!busy} />
              : <Button testID="publish-post" icon="paper-plane" title={busy || t('Post')} onPress={post} disabled={!!busy || preparing} />}
            <ErrorText>{error}</ErrorText>
          </View>
        </Column>
      </ScrollView>
    </Screen>
  );
}
