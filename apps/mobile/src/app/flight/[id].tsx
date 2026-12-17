/**
 * The post-flight reveal: the route draws itself, new hexes pop in, hexes
 * taken from other pilots flip with their display name, airports get
 * stamped (a stamp drops as the route reaches each new one, and they drop
 * into the collection again on the way out) and the totals tick up. Skippable, and it jumps straight to the
 * finished picture when the phone asks for reduced motion.
 *
 * Everything shown comes from the server (my_flight_reveal); this screen
 * only animates it.
 *
 * Once it has played, a scored flight without a post of yours offers Add
 * caption and Add photos above Share and Done, and Done becomes Post.
 */
import { cellsToGeoJSON, compactNumber, gameConfig, planReveal, revealFrame, type RevealPlan } from '@airspace/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, Platform, ScrollView, Switch, Text, View } from 'react-native';
import { colors, space } from '../../theme';
import Emblem from '../../components/Emblem';
import { StampCollect, StampDrop, type DropAirport } from '../../components/StampDrop';
import { getSettings, useSettings } from '../../lib/settings';
import HexMap from '../../components/HexMap';
import { Button, ErrorText, Loading, Screen } from '../../components/ui';
import { mapRegions, routeBounds, textToH3, type HexFeatures } from '../../lib/hexes';
import { heldReason } from '../../lib/held';
import { supabase } from '../../lib/supabase';
import { useMyPilot } from '../../lib/pilot';
import ShareStory from '../../components/ShareStory';
import { AircraftAvatar, avatarKind } from '../../components/Aircraft';
import type { Story } from '../../components/StoryCard';
import { fmtDate } from '../../lib/time';
import { flightStory } from '../../lib/flightStory';
import { CaptionBox, PhotoTiles, usePostPhotos } from '../../components/PostCompose';
import { publishPost } from '../../lib/posts';
import { useSession } from '../../lib/session';
import { useUnverified } from '../../lib/verified';
import { t, tn } from '../../lib/i18n';

interface RevealData {
  flight: { id: string; status: string; started_at: string | null; airborne_km: number | null; airborne_sec: number | null; flags: string[] };
  route: { coordinates: [number, number][][] } | null;
  cells: { cell: string; new: boolean; taken: boolean; taken_from: string | null }[];
  airports: { ident: string; name: string; lat: number; lon: number; new: boolean }[];
  totals: { hexes: number; airports: number };
}

/** About 5 to 10 seconds, longer for longer flights. */
const durationMs = (vertices: number) => Math.min(10_000, Math.max(5_000, 4_000 + vertices * 3));
const FRAME_MS = 50;

export default function Reveal() {
  // fresh: opened right after scoring, so the new stamps go into the collection on the way out.
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const [data, setData] = useState<RevealData | null>(null);
  const { session } = useSession();
  const unverified = useUnverified(id, session?.user.id);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [run, setRun] = useState(0);
  const reduceMotion = useRef(false);
  const skipped = useRef(false);
  const pilot = useMyPilot();
  const settings = useSettings();
  const [systemStill, setSystemStill] = useState(false);
  const still = settings.reduceMotion || systemStill;
  // Stamps waiting to drop during the route, and which have dropped this run.
  const [drops, setDrops] = useState<DropAirport[]>([]);
  const dropped = useRef(new Set<string>());
  const [collecting, setCollecting] = useState(false);
  // The post, written right here (Morgan): caption, up to 4 photos, route on or off.
  const [canPost, setCanPost] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);
  const [caption, setCaption] = useState('');
  const [showMap, setShowMap] = useState(true);
  const [posting, setPosting] = useState('');
  const [postError, setPostError] = useState('');
  const pics = usePostPhotos(setPostError);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { reduceMotion.current = v; setSystemStill(v); }).catch(() => {});
    supabase.rpc('my_flight_reveal', { p_flight: id }).then(({ data: d, error: e }) => {
      if (e) setError(e.message);
      else if (!d) setError(t('Flight not found.'));
      else {
        setData(d as RevealData);
        if ((d as RevealData).flight.status === 'scored') {
          supabase.rpc('flight_post', { p_flight: id }).then(({ data: p, error: pe }) => setCanPost(!pe && !p));
        }
      }
    });
  }, [id]);

  const plan: RevealPlan | null = useMemo(() => data && planReveal({
    route: data.route?.coordinates ?? [],
    cells: data.cells.map((c) => ({ cell: textToH3(c.cell), isNew: c.new, taken: c.taken, takenFrom: c.taken_from })),
    airports: data.airports.map((a) => ({ ...a, isNew: a.new })),
    totals: data.totals,
  }, gameConfig.hex.resolution), [data]);

  // One polygon per cell, built once.
  const polygons = useMemo(() => {
    const m = new Map<string, HexFeatures['features'][number]>();
    for (const c of plan?.cells ?? []) m.set(c.cell, cellsToGeoJSON([c.cell], { kind: c.taken ? t('taken') : c.isNew ? 'new' : 'known' }).features[0]!);
    return m;
  }, [plan]);
  const fitTo = useMemo(() => (plan ? routeBounds(plan.lines) : null), [plan]);
  const regions = useMemo(() => mapRegions(), []);

  // The animation clock.
  useEffect(() => {
    if (!plan) return;
    skipped.current = false;
    dropped.current = new Set();
    setDrops([]);
    if (reduceMotion.current || getSettings().reduceMotion) { setProgress(1); return; }
    const total = durationMs(plan.vertexCount);
    let start: number | null = null, last = 0, raf = 0;
    const tick = (t: number) => {
      if (skipped.current) return;
      start ??= t;
      const p = Math.min(1, (t - start) / total);
      if (t - last >= FRAME_MS || p >= 1) { last = t; setProgress(p); }
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setProgress(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [plan, run]);

  const frame = useMemo(() => (plan ? revealFrame(plan, progress) : null), [plan, progress]);
  const hexes: HexFeatures = useMemo(
    () => ({ type: 'FeatureCollection', features: (frame?.cells ?? []).map((c) => polygons.get(c.cell)!).filter(Boolean) }),
    [frame, polygons],
  );
  // A stamp drops each time the route reaches a new airport (not after a skip:
  // the stamps still drop into the collection on the way out).
  useEffect(() => {
    if (!frame || skipped.current || still) return;
    const fresh = frame.airports.filter((a) => a.isNew && !dropped.current.has(a.ident));
    if (!fresh.length) return;
    for (const a of fresh) dropped.current.add(a.ident);
    const named = fresh.map((a) => ({ ident: a.ident, name: data?.airports.find((x) => x.ident === a.ident)?.name ?? '' }));
    setDrops((q) => [...q, ...named]);
  }, [frame, data, still]);
  const newAirports: DropAirport[] = useMemo(() => (data?.airports ?? []).filter((a) => a.new).map((a) => ({ ident: a.ident, name: a.name })), [data]);

  // Which way the aircraft points: along the last stretch of the route drawn so far.
  const heading = useMemo(() => {
    const lines = frame?.lines ?? [];
    const l = lines[lines.length - 1];
    if (!l || l.length < 2) return 0;
    const [a, b] = [l[Math.max(0, l.length - 4)]!, l[l.length - 1]!];
    const dx = (b[0] - a[0]) * Math.cos((b[1] * Math.PI) / 180), dy = b[1] - a[1];
    return dx === 0 && dy === 0 ? 0 : (Math.atan2(dx, dy) * 180) / Math.PI;
  }, [frame]);
  const overlay = useMemo(() => ({ route: frame?.lines ?? [], head: frame?.done ? null : frame?.head ?? null, airports: frame?.airports ?? [], fitTo, routeColor: unverified ? colors.muted : undefined }), [frame, fitTo, unverified]);

  // The share card: this flight's hexes as a shape, and its numbers. No route, times or registration.
  const story: Story | null = useMemo(() => (data && pilot ? flightStory(data, pilot) : null), [data, pilot]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/flights'));
  const done = () => (fresh && newAirports.length ? setCollecting(true) : close());
  const drafted = caption.trim().length > 0 || pics.photos.length > 0;
  const post = async () => {
    setPostError('');
    const n = pics.photos.length;
    setPosting(n ? t('Uploading photo {k} of {n}…', { k: 1, n }) : t('Posting…'));
    try {
      await publishPost(id, caption, showMap, pics.photos, (k) => setPosting(k < n ? t('Uploading photo {k} of {n}…', { k: k + 1, n }) : t('Posting…')));
      setCanPost(false);
      setPosting('');
      done();
    } catch (e) { setPostError((e as Error).message); setPosting(''); }
  };
  if (error) return <Screen><View style={{ padding: 16 }}><ErrorText>{error}</ErrorText><Button title={t('Back')} kind="plain" onPress={close} /></View></Screen>;
  if (!data || !frame) return <Screen><Loading /></Screen>;

  const c = frame.counters;
  const held = data.flight.status === 'flagged';
  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.line }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{data.flight.started_at ? fmtDate(data.flight.started_at) : t('Your flight')}</Text>
        <Text style={{ color: colors.muted }}>{data.flight.airborne_km ? `${Math.round(data.flight.airborne_km / 1.852)} NM` : ''}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <HexMap hexes={hexes} overlay={overlay} regions={regions} headMarker={pilot ? <AircraftAvatar testID="reveal-avatar" kind={avatarKind(pilot.emblem)} color={pilot.emblem.color} size={54} heading={heading} /> : undefined} />
        {drops[0] ? <StampDrop key={drops[0].ident} airport={drops[0]} still={still} onDone={() => setDrops((q) => q.slice(1))} /> : null}
      </View>
      <ScrollView style={{ maxHeight: 260, flexGrow: 0, backgroundColor: colors.card, borderTopWidth: 1, borderColor: colors.line }} contentContainerStyle={{ padding: space.lg, paddingBottom: space.sm, gap: space.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Stat testID="reveal-new" value={c.newHexes} label={tn(c.newHexes, 'new hex', 'new hexes')} color={colors.accent} />
          <Stat testID="reveal-taken" value={c.takeovers} label={t('taken')} color={colors.rival} />
          <Stat testID="reveal-airports" value={c.newAirports} label={tn(c.newAirports, 'new airport', 'new airports')} color={colors.warn} />
        </View>
        <Text testID="reveal-totals" style={{ marginTop: space.sm, color: colors.text, fontSize: 15 }}>
          {t('Your map: {hexes} · {airports}', { hexes: tn(c.totalHexes, '{n} hex', '{n} hexes'), airports: tn(c.totalAirports, '{n} airport', '{n} airports') })}
        </Text>
        {frame.takenFrom.map((tf) => (
          <Text key={tf.name ?? '-'} style={{ marginTop: 6, color: colors.rival, fontWeight: '700' }}>
            {tn(tf.count, 'Took {n} hex from {name}', 'Took {n} hexes from {name}', { name: tf.name ?? t('another pilot') })}
          </Text>
        ))}
        {frame.airports.map((a) => (
          <Text key={a.ident} style={{ marginTop: 6, color: colors.text }}>
            {a.isNew ? t('★ New stamp: ') : '✓ '}{a.ident} {a.name}
          </Text>
        ))}
        {frame.done && c.hexes > 0 && c.newHexes === 0 && c.takeovers === 0 ? (
          <Text style={{ marginTop: 6, color: colors.muted }}>{t('No new hexes this time.')}</Text>
        ) : null}
        {unverified && frame.done ? (
          <Text testID="reveal-unverified" style={{ marginTop: 6, color: colors.muted }}>{unverified.why}</Text>
        ) : null}
        {held && frame.done ? (
          <Text testID="reveal-held" style={{ marginTop: 6, color: colors.warn }}>{heldReason(data.flight.flags)}</Text>
        ) : null}
      </ScrollView>
      {/* The actions stay on screen, whatever the height of the details above. */}
      <View style={{ backgroundColor: colors.card, paddingHorizontal: space.lg, paddingBottom: space.lg, paddingTop: space.sm, gap: space.sm }}>
        {frame.done ? (
          <>
            {canPost ? (
              <View testID="reveal-compose" style={{ gap: space.sm }}>
                {captionOpen ? <CaptionBox value={caption} onChange={setCaption} minHeight={64} autoFocus /> : null}
                {pics.photos.length || pics.preparing ? <PhotoTiles photos={pics.photos} preparing={pics.preparing} onAdd={pics.add} onRemove={pics.remove} size={56} /> : null}
                {!captionOpen || !(pics.photos.length || pics.preparing) ? (
                  <View style={{ flexDirection: 'row', gap: space.md }}>
                    {!captionOpen ? <View style={{ flex: 1 }}><Button testID="reveal-add-caption" title={t('Add caption')} icon="create-outline" kind="plain" onPress={() => setCaptionOpen(true)} /></View> : null}
                    {!(pics.photos.length || pics.preparing) ? <View style={{ flex: 1 }}><Button testID="reveal-add-photos" title={t('Add photos')} icon="images-outline" kind="plain" onPress={pics.add} /></View> : null}
                  </View>
                ) : null}
                {drafted ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
                    <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>{t('Show route and airports')}</Text>
                    <Switch testID="reveal-show-map" accessibilityLabel={t('Show route and airports')} value={showMap} onValueChange={setShowMap} />
                  </View>
                ) : null}
                {postError ? <ErrorText>{postError}</ErrorText> : null}
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}><Button title={t('Replay')} icon="refresh" kind="plain" onPress={() => setRun((r) => r + 1)} /></View>
              <View style={{ flex: 1 }}><ShareStory testID="reveal-share" story={story} /></View>
            </View>
            {canPost && drafted
              ? <Button testID="reveal-post" title={posting || t('Post and finish')} icon="paper-plane" onPress={post} disabled={!!posting || pics.preparing} />
              : <Button testID="reveal-done" title={t('Done')} onPress={done} />}
          </>
        ) : (
          <Button testID="reveal-skip" title={t('Skip')} kind="plain" onPress={() => { skipped.current = true; setDrops([]); setProgress(1); }} />
        )}
      </View>
      </KeyboardAvoidingView>
      {collecting ? <StampCollect airports={newAirports} still={still} onDone={close} /> : null}
    </Screen>
  );
}

function Stat({ value, label, color, testID }: { value: number; label: string; color: string; testID: string }) {
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <Text testID={testID} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontSize: 32, fontWeight: '900', color }}>{compactNumber(value)}</Text>
      <Text style={{ color: colors.muted, fontSize: 13 }}>{label}</Text>
    </View>
  );
}
