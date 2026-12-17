/**
 * Another pilot's public profile: only for pilots who turned on "Let other
 * pilots find my profile". Name, emblem, title, frame, club and lifetime
 * counts. Never flights, times, places, home airport or registrations, except
 * in the posts a pilot chose to share, which only their followers see.
 */
import FollowCounts from '../../components/FollowCounts';
import { compactNumber, emblemOrDefault, explorerLevel, titleLabel } from '@airspace/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { AircraftAvatar, avatarKind } from '../../components/Aircraft';
import Banner from '../../components/Banner';
import Emblem from '../../components/Emblem';
import PilotActions, { type Target } from '../../components/PilotActions';
import HexMap from '../../components/HexMap';
import PostCard from '../../components/PostCard';
import { hexGeoJSON } from '../../lib/hexes';
import { loadPosts, type Post } from '../../lib/posts';
import { Button, Card, Chip, Column, ErrorText, Icon, Loading, P, Screen, Section, TopBar, type IconName } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import { colors, space, type } from '../../theme';
import { locale, t, tMaybe, tn } from '../../lib/i18n';

interface PublicProfile {
  bio?: string;
  beta_tester?: boolean;
  seed: string; display_name: string; emblem: unknown; title_id: string | null; frame_id: string | null; colour_id?: string | null; is_me: boolean; following: boolean; requested?: boolean; follows_you?: boolean; private?: boolean; can_message?: boolean; club: string | null; followers?: number; following_count?: number; mutuals?: number; mutual_names?: string[]; nickname?: string | null;
  counts: { flights: number; hexes: number; airports: number; months_flown: number; regions: number; followers: number };
}

export default function PilotProfile() {
  const { seed } = useLocalSearchParams<{ seed: string }>();
  const [p, setP] = useState<PublicProfile | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  // Their posts: only once you follow them (or your own).
  const [posts, setPosts] = useState<Post[]>([]);
  // Their personal map: only when they show it on their profile and you may see their posts.
  const [map, setMap] = useState<{ cells: string[]; airports: { ident: string; lat: number; lon: number }[] } | null>(null);
  const hexes = useMemo(() => hexGeoJSON(map?.cells ?? []), [map]);
  const overlay = useMemo(() => ({ route: [], head: null, airports: (map?.airports ?? []).map((a) => ({ lon: a.lon, lat: a.lat, isNew: false })) }), [map]);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('pilot_profile', { p_seed: seed });
    if (e) setError(e.message); else setP(data as PublicProfile);
    supabase.rpc('pilot_map', { p_seed: seed }).then(({ data: m }) => setMap(m?.shared ? m : null));
    setPosts(await loadPosts({ seed }).catch(() => []));
  }, [seed]);
  useEffect(() => { load(); }, [load]);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/boards'));
  // The button flips at once (under 400 ms feels instant); the profile, posts
  // and map catch up behind it, and a refusal puts the button back.
  const follow = async (on: boolean) => {
    if (!p) return;
    const before = p;
    setBusy(true); setError('');
    setP({ ...p, following: on && !p.private, requested: on && !!p.private });
    const { error: e } = await supabase.rpc('follow_pilot', { p_seed: seed, p_follow: on });
    setBusy(false);
    if (e) { setP(before); setError(e.message); return; }
    load();
  };
  if (!p) return <Screen><TopBar title={t('Pilot')} onBack={back} />{error ? <Card><Icon name="lock-closed" color={colors.muted} /><P muted>{error}</P></Card> : <Loading />}</Screen>;
  const emblem = emblemOrDefault(p.emblem, p.seed);
  const title = tMaybe(titleLabel(p.title_id));
  const c = p.counts;
  return (
    <Screen>
      <TopBar title={p.display_name} onBack={back} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          <View style={{ marginHorizontal: space.lg, marginTop: space.lg }}>
            <Banner frame={p.frame_id} colour={p.colour_id}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
                <Emblem emblem={emblem} name={p.display_name} size={104} ring={colors.card} />
                <AircraftAvatar testID="public-avatar" kind={avatarKind(emblem)} color={emblem.color} size={104} heading={20} />
              </View>
            </Banner>
          </View>
          <View style={{ alignItems: 'center', paddingTop: space.md, paddingHorizontal: space.lg }}>
            <Text testID="public-name" style={[type.title, { color: colors.text }]}>{p.display_name}</Text>
            {title ? <Text style={{ color: colors.accent, fontWeight: '800', fontSize: 15, marginTop: space.xs }}>{title}</Text> : null}
            {p.bio ? <Text testID="public-bio" style={{ fontSize: 15, lineHeight: 21, color: colors.text, textAlign: 'center', marginTop: space.sm, paddingHorizontal: space.md }}>{p.bio}</Text> : null}
            <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap', justifyContent: 'center', marginTop: space.md }}>
              <Chip icon="compass" label={t('Explorer level {n}', { n: explorerLevel(c.hexes).level })} />
              {p.beta_tester ? <Chip icon="flask" label={t('Beta tester')} /> : null}
              {p.club ? <Chip icon="shield" label={p.club} /> : null}
              {p.private ? <Chip icon="lock-closed" label={t('Private')} /> : null}
              {p.follows_you && !p.is_me ? <Chip icon="person" label={t('Follows you')} /> : null}
              {p.nickname ? <Chip icon="pricetag" label={t('Your nickname: {name}', { name: p.nickname })} /> : null}
            </View>
            <FollowCounts followers={p.followers ?? c.followers} following={p.following_count ?? 0}
              mutuals={p.is_me ? undefined : p.mutuals} mutualNames={p.mutual_names} />
          </View>
          {!p.is_me ? (
            <View style={{ marginHorizontal: space.lg }}>
              {p.following
                ? <Button testID="unfollow" kind="plain" icon="checkmark" title={t('Following')} onPress={() => follow(false)} disabled={busy} />
                : p.requested
                  ? <Button testID="cancel-request" kind="plain" icon="time-outline" title={t('Requested')} onPress={() => follow(false)} disabled={busy} />
                  : <Button testID="follow" icon="person-add" title={p.private ? t('Ask to follow') : t('Follow')} onPress={() => follow(true)} disabled={busy} />}
              {!p.is_me ? <Button testID="message-pilot" kind="plain" icon="chatbubble-ellipses-outline" title={t('Message')} onPress={() => router.push(`/messages/${p.seed}`)} /> : null}
              <ErrorText>{error}</ErrorText>
            </View>
          ) : null}
          <Section title={t('Totals')}>
            <Card testID="public-totals">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Total icon="airplane" value={c.flights} label={tn(c.flights, 'flight', 'flights')} />
                <Total icon="grid" value={c.hexes} label={t('hexes')} />
                <Total icon="ribbon" value={c.airports} label={tn(c.airports, 'airport', 'airports')} />
                <Total icon="calendar" value={c.months_flown} label={tn(c.months_flown, 'month flown', 'months flown')} />
                <Total icon="map" value={c.regions} label={tn(c.regions, 'region', 'regions')} />
              </View>
            </Card>
          </Section>
          {map && map.cells.length ? (
            <Section title={t('Map')}>
              <View testID="pilot-map" style={{ height: 300, marginHorizontal: space.lg, borderRadius: 22, overflow: 'hidden', borderWidth: 1, borderColor: colors.line }}>
                <HexMap hexes={hexes} overlay={overlay} padding={30} />
              </View>
              <Text testID="pilot-map-count" style={{ color: colors.muted, fontSize: 13, marginHorizontal: space.lg, marginTop: space.sm }}>
                {tn(map.cells.length, '{n} hex', '{n} hexes', { n: map.cells.length.toLocaleString(locale()) })} · {tn(map.airports.length, '{n} airport', '{n} airports')}
              </Text>
            </Section>
          ) : null}
          {posts.length ? (
            <Section title={t('Posts')}>
              {posts.map((post) => <PostCard key={post.id} post={post} onChanged={load} />)}
            </Section>
          ) : !p.is_me && !p.following && p.private ? (
            <Card testID="private-posts"><View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}><Icon name="lock-closed" color={colors.muted} /><P muted>{t('Posts are for approved followers.')}</P></View></Card>
          ) : null}
          {!p.is_me ? <View style={{ marginHorizontal: space.lg }}><Button kind="plain" icon="flag-outline" title={t('Report or block')} onPress={() => setTarget({ kind: 'pilot', seed: p.seed, name: p.display_name })} /></View> : null}
        </Column>
      </ScrollView>
      <PilotActions target={target} onClose={() => setTarget(null)} onBlocked={back} />
    </Screen>
  );
}

function Total({ icon, value, label }: { icon: IconName; value: number; label: string }) {
  return (
    <View style={{ width: '30%', flexGrow: 1, minWidth: 96, padding: space.md, borderRadius: 16, backgroundColor: colors.raised }}>
      <Icon name={icon} size={18} color={colors.accent} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[type.h, type.number, { color: colors.text, marginTop: space.xs }]}>{compactNumber(value)}</Text>
      <Text numberOfLines={1} style={[type.small, { color: colors.muted }]}>{label}</Text>
    </View>
  );
}
