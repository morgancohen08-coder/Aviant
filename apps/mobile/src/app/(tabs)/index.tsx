import { gameConfig, regionBounds, regionCells } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../theme';
import HexMap from '../../components/HexMap';
import { useBarRoom } from '../../components/GlassTabBar';
import MapMenu from '../../components/MapMenu';
import { Button, Card, Column, ErrorText, Icon, P, Screen, Segmented, type IconName } from '../../components/ui';
import { hexGeoJSON, mapRegions, ownedGeoJSON, textToH3, type HexFeatures, type MapRegion } from '../../lib/hexes';
import { today } from '../../lib/time';
import { supabase } from '../../lib/supabase';
import { currentSeason, shiftSeason } from '../../lib/time';
import { useLoginReplay } from '../../lib/mapReplay';
import { useStill } from '../../lib/motion';

/** How long the ranked and club count shows before it fades (Morgan: no bar over the map). */
const TOAST_MS = 3500;

type Mode = 'personal' | 'ranked' | 'club';
const MODES: { value: Mode; label: string; icon: IconName }[] = [
  { value: 'personal', label: 'Personal', icon: 'compass' },
  { value: 'ranked', label: 'Ranked', icon: 'trophy' },
  { value: 'club', label: 'Club', icon: 'shield' },
];

/**
 * Three maps (Morgan's model):
 * - Personal: every hex you've ever flown over. Never fades, no points. Works with one user.
 * - Ranked: this month's owners. The last pilot to fly a hex (by flight time) owns it; resets monthly.
 * - Club: armor. Each club pilot adds 1, a rival pilot takes 1 off, never 0 once flown; resets monthly.
 */
export default function MyMap() {
  const barRoom = useBarRoom();
  // No header over the map (Morgan): the floating controls sit under the status bar instead.
  const top = useSafeAreaInsets().top;
  const [mode, setMode] = useState<Mode>('personal');
  const [season, setSeason] = useState(currentSeason());
  const [hexes, setHexes] = useState<HexFeatures>(hexGeoJSON([]));
  const [summary, setSummary] = useState('');
  // The ranked and club count: a short pill under the month that fades on its own.
  const [toast, setToast] = useState('');
  const [toastKey, setToastKey] = useState(0);
  const showToast = (t: string) => { setToast(t); setToastKey((k) => k + 1); };
  const [error, setError] = useState('');
  // Why a ranked or club map might be empty: not opted in, no club, or club membership not started yet.
  const [optIn, setOptIn] = useState<boolean | null>(null);
  const [hint, setHint] = useState('');
  // Hexes that are yours on the current map (to count them per region).
  const [myCells, setMyCells] = useState<Set<string>>(new Set());
  // Region borders and names; a tapped region zooms in and shows who holds it this week.
  const regions: MapRegion[] = useMemo(() => mapRegions(), []);
  const [region, setRegion] = useState<string | null>(null);
  const [standings, setStandings] = useState<{ place: number; display_name: string; is_me: boolean }[] | null>(null);
  const openRegion = async (id: string) => {
    setRegion(id); setStandings(null);
    const { data } = await supabase.rpc('region_standings', { p_kind: 'area', p_id: id, p_period: 'week', p_date: today() });
    setStandings((data ?? []) as never);
  };
  const sel = gameConfig.regions.areas.find((r) => r.id === region) ?? null;
  const focus = useMemo(() => (sel ? regionBounds(sel) : null), [sel]);
  const selCells = useMemo(() => (sel ? regionCells(sel) : []), [sel]);


  // Login replay: the ranked map since your last visit, played once when the map first opens.
  const { replay, skip } = useLoginReplay(true);

  const latest = useRef(0);
  const load = useCallback(async (m: Mode, s: string) => {
    const req = ++latest.current;
    setError(''); setHint(''); setToast('');
    let heldNote = '';
    if (m !== 'personal') {
      const from = `${s}-01T00:00:00Z`, to = `${shiftSeason(s, 1)}-01T00:00:00Z`;
      const [{ data: prof }, { count: held }] = await Promise.all([
        supabase.from('profiles').select('competitive_opt_in').single(),
        supabase.from('flights').select('id', { count: 'exact', head: true }).eq('status', 'flagged').gte('started_at', from).lt('started_at', to),
      ]);
      if (req !== latest.current) return;
      setOptIn(!!prof?.competitive_opt_in);
      // Held flights (they look computer-made) are on the personal map only: say so, or the map looks broken.
      if (held) heldNote = `${held === 1 ? '1 of your flights' : `${held} of your flights`} this month ${held === 1 ? 'is' : 'are'} held for review (the track looks computer-made), so ${held === 1 ? 'it isn\'t' : 'they aren\'t'} on this map. See Flights.`;
    }
    const setHintWithHeld = (h: string) => setHint([heldNote, h].filter(Boolean).join(' '));
    if (m === 'personal') {
      const { data, error: e } = await supabase.from('personal_cells').select('cell::text');
      if (req !== latest.current) return;
      if (e) { setError(e.message); return; }
      const cells = (data ?? []).map((r: { cell: string }) => r.cell);
      setHexes(hexGeoJSON(cells));
      setMyCells(new Set(cells.map(textToH3)));
      setSummary(cells.length === 0 ? 'No hexes yet. Upload a flight to start your map.' : `${cells.length} hexes flown`);
      return;
    }
    if (m === 'ranked') {
      const { data, error: e } = await supabase.rpc('competitive_map', { p_season: s }).select('cell::text, is_me');
      if (req !== latest.current) return;
      if (e) { setError(e.message); return; }
      const rows = (data ?? []) as unknown as { cell: string; is_me: boolean }[];
      const mine = rows.filter((r) => r.is_me).length;
      setMyCells(new Set(rows.filter((r) => r.is_me).map((r) => textToH3(r.cell))));
      setHexes(ownedGeoJSON(rows.map((r) => ({ cell: r.cell, mine: r.is_me }))));
      showToast(rows.length === 0 ? 'Nobody owns a hex this month yet.' : `You own ${mine} of ${rows.length} hexes`);
      setHintWithHeld(mine === 0 && !heldNote ? 'None of your flights this month own a hex. Flights from earlier months are under ‹.' : '');
      return;
    }
    const { data, error: e } = await supabase.rpc('club_map', { p_season: s }).select('cell::text, team_name, armor, is_mine');
    if (req !== latest.current) return;
      if (e) { setError(e.message); return; }
    const rows = (data ?? []) as unknown as { cell: string; team_name: string; armor: number; is_mine: boolean | null }[];
    const max = gameConfig.clubs.maxArmor;
    setHexes(ownedGeoJSON(rows.map((r) => ({ cell: r.cell, mine: !!r.is_mine, opacity: 0.15 + 0.5 * (r.armor / max) }))));
    const mine = rows.filter((r) => r.is_mine);
    setMyCells(new Set(mine.map((r) => textToH3(r.cell))));
    const { data: team } = await supabase.rpc('my_team');
    if (req !== latest.current) return;
    const me = ((team ?? []) as { team_name: string; is_me: boolean; counts_from: string }[]).find((t) => t.is_me);
    if (!me) setHintWithHeld('You\'re not in a club. Start one or join with a code in Profile.');
    else if (Date.parse(me.counts_from) > Date.now()) setHintWithHeld(`Your ${me.team_name} membership counts from ${me.counts_from.slice(0, 10)} 00:00Z (the next Monday), so earlier flights aren't on the club map.`);
    else setHintWithHeld(mine.length === 0 && !heldNote ? 'None of your club\'s flights this month hold a hex. Flights from earlier months are under ‹.' : '');
    const myClub = mine[0]?.team_name;
    showToast(rows.length === 0 ? 'No club hexes this month yet.'
      : myClub ? `${myClub} holds ${mine.length} of ${rows.length} club hexes`
      : `${rows.length} club hexes`);
  }, []);

  useFocusEffect(useCallback(() => { load(mode, season); }, [mode, season, load]));

  const still = useStill();
  const toastFade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!toast) return;
    toastFade.setValue(still ? 1 : 0);
    if (!still) Animated.timing(toastFade, { toValue: 1, duration: 180, useNativeDriver: false }).start();
    const t = setTimeout(() => {
      if (still) { setToast(''); return; }
      Animated.timing(toastFade, { toValue: 0, duration: 400, useNativeDriver: false }).start(({ finished }) => { if (finished) setToast(''); });
    }, TOAST_MS);
    return () => clearTimeout(t);
  }, [toastKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Opting in is the pilot's choice (private by default); the worker then replays the months, so look again shortly after.
  const joinMaps = async () => {
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles').update({ competitive_opt_in: true }).eq('id', u.user!.id);
    if (e) { setError(e.message); return; }
    setOptIn(true);
    for (const wait of [1500, 4000, 8000]) setTimeout(() => load(mode, season), wait);
  };

  // A card over the map only when there's something to do: an empty personal map, the opt-in, a hint or an error.
  const showCard = !sel && (mode === 'personal' ? hexes.features.length === 0 || !!error
    : !!error || optIn === false || (!!hint && !!optIn));

  return (
    <Screen>
      <View style={{ flex: 1 }}>
        <HexMap hexes={replay?.hexes ?? hexes} padding={{ top: 120 + top, bottom: (sel || showCard ? 294 : 110) + barRoom, left: 40, right: 40 }}
          overlay={replay?.overlay} markers={replay?.markers}
          regions={regions} selectedRegion={region} onRegionPress={openRegion} focus={replay?.fitTo ?? focus} />
        {replay ? (
          <View pointerEvents="box-none" style={{ position: 'absolute', top: top + 12, left: 0, right: 0, alignItems: 'center' }}>
            <View testID="map-replay" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 4, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>Since your last visit</Text>
              <Pressable testID="skip-replay" accessibilityRole="button" accessibilityLabel="Skip" onPress={skip}
                style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.accent }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.accentText }}>Skip</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {/* Floating controls over the map (out of the way while the replay plays). */}
        <View pointerEvents="box-none" style={{ position: 'absolute', top, left: 0, right: 0, display: replay ? 'none' : 'flex' }}>
          <Segmented testID="map-mode" value={mode} onChange={setMode} options={MODES} floating />
          {mode !== 'personal' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 10, marginTop: 8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => setSeason(shiftSeason(season, -1))} style={{ padding: 6 }}><Icon name="chevron-back" color={colors.accent} /></Pressable>
              <Text testID="map-season" style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{season}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Next month" disabled={season >= currentSeason()} onPress={() => setSeason(shiftSeason(season, 1))} style={{ padding: 6 }}><Icon name="chevron-forward" color={season >= currentSeason() ? colors.line : colors.accent} /></Pressable>
            </View>
          ) : null}
          {toast && mode !== 'personal' ? (
            <Animated.View testID="map-toast" pointerEvents="none" accessibilityLiveRegion="polite" style={{ opacity: toastFade, alignSelf: 'center', marginTop: 8, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{toast}</Text>
            </Animated.View>
          ) : null}
        </View>
        {/* The card at the bottom: only when there's something to do (out of the way while the replay plays). */}
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: barRoom, display: replay ? 'none' : 'flex' }}>
          <Column>
            {/* The hub: pages that aren't in the tab bar fan out from here. */}
            <View pointerEvents="box-none" style={{ marginBottom: 10 }}><MapMenu /></View>
            {sel ? (
              <Card testID="region-card" style={{ marginBottom: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Icon name="map" color={colors.accent} />
                  <Text testID="region-name" style={{ flex: 1, fontSize: 17, fontWeight: '800', color: colors.text }}>{sel.name}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Close region" onPress={() => setRegion(null)} hitSlop={12}><Icon name="close-circle" color={colors.muted} /></Pressable>
                </View>
                <Text testID="region-mine" style={{ fontSize: 14, color: colors.text, marginTop: 6 }}>
                  {mode === 'personal' ? 'You\'ve flown' : mode === 'ranked' ? 'You hold' : 'Your club holds'} {selCells.filter((c) => myCells.has(c)).length} of its {selCells.length} hexes{mode === 'personal' ? '' : ' this month'}.
                </Text>
                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.muted, marginTop: 10, letterSpacing: 0.6 }}>THIS WEEK</Text>
                {standings === null ? <Text style={{ color: colors.muted, marginTop: 4 }}>Loading…</Text>
                  : standings.length === 0 ? <Text style={{ color: colors.muted, marginTop: 4 }}>Nobody yet this week.</Text>
                  : standings.slice(0, 3).map((r) => (
                    <Text key={r.place + r.display_name} style={{ fontSize: 15, color: colors.text, marginTop: 4, fontWeight: r.is_me ? '800' : '500' }}>
                      #{r.place} {r.display_name}{r.is_me ? ' (you)' : ''}
                    </Text>
                  ))}
              </Card>
            ) : null}
            {/* Personal map: just the map (Morgan). The explorer level lives on Profile; a card only while the map is empty. */}
            {!showCard ? null : <Card style={{ marginBottom: 12 }}>
              {mode === 'personal' ? <Text testID="hex-total" style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{summary}</Text> : null}
              {mode === 'personal' && hexes.features.length === 0 ? (
                <Button testID="get-flights-in" title="How to get your flights in" icon="cloud-upload" onPress={() => router.push('/get-flights-in')} />
              ) : null}
              {mode !== 'personal' && optIn === false ? (
                <View testID="opt-in-prompt">
                  <P>You're not on the ranked and club maps yet.</P>
                  <Button testID="join-maps" title="Put me on the ranked and club maps" icon="flag" onPress={joinMaps} />
                </View>
              ) : null}
              {hint && optIn ? <Text testID="map-hint" style={{ fontSize: 14, color: colors.text }}>{hint}</Text> : null}
              <ErrorText>{error}</ErrorText>
            </Card>}
          </Column>
        </View>
      </View>
    </Screen>
  );
}
