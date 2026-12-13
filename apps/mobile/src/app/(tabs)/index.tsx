import { crownTitle, explorerLevel, gameConfig, regionBounds, regionCells, regionOutline, type TitleStyle } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { colors } from '../../theme';
import HexMap from '../../components/HexMap';
import { useBarRoom } from '../../components/GlassTabBar';
import { AircraftAvatar, avatarKind } from '../../components/Aircraft';
import { useMyPilot } from '../../lib/pilot';
import { Button, Card, Column, ErrorText, Icon, P, Screen, Segmented, type IconName } from '../../components/ui';
import { hexGeoJSON, ownedGeoJSON, textToH3, type HexFeatures, type MapRegion } from '../../lib/hexes';
import { today } from '../../lib/time';
import { supabase } from '../../lib/supabase';
import { currentSeason, shiftSeason } from '../../lib/time';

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
  const [mode, setMode] = useState<Mode>('personal');
  const [season, setSeason] = useState(currentSeason());
  const [hexes, setHexes] = useState<HexFeatures>(hexGeoJSON([]));
  const [summary, setSummary] = useState('');
  const [error, setError] = useState('');
  // Why a ranked or club map might be empty: not opted in, no club, or club membership not started yet.
  const [optIn, setOptIn] = useState<boolean | null>(null);
  const [hint, setHint] = useState('');
  // Hexes that are yours on the current map (to count them per region).
  const [myCells, setMyCells] = useState<Set<string>>(new Set());
  // Region borders and names; a tapped region zooms in and shows who holds it this week.
  const regions: MapRegion[] = useMemo(() => gameConfig.regions.areas.map((r) => ({ id: r.id, name: r.name, lat: r.lat, lon: r.lon, outline: regionOutline(r) })), []);
  const [region, setRegion] = useState<string | null>(null);
  const [standings, setStandings] = useState<{ place: number; display_name: string; title_style: TitleStyle; is_me: boolean }[] | null>(null);
  const openRegion = async (id: string) => {
    setRegion(id); setStandings(null);
    const { data } = await supabase.rpc('region_standings', { p_kind: 'area', p_id: id, p_period: 'week', p_date: today() });
    setStandings((data ?? []) as never);
  };
  const sel = gameConfig.regions.areas.find((r) => r.id === region) ?? null;
  const focus = useMemo(() => (sel ? regionBounds(sel) : null), [sel]);
  const selCells = useMemo(() => (sel ? regionCells(sel) : []), [sel]);

  // Your aircraft, parked where your latest flight ended (only you see this map).
  const pilot = useMyPilot();
  const [parked, setParked] = useState<[number, number] | null>(null);
  useFocusEffect(useCallback(() => {
    supabase.from('flights').select('id').in('status', ['scored', 'flagged']).order('started_at', { ascending: false }).limit(1).then(async ({ data }) => {
      const id = data?.[0]?.id;
      if (!id) { setParked(null); return; }
      const { data: r } = await supabase.rpc('my_flight_reveal', { p_flight: id });
      const lines = (r?.route?.coordinates ?? []) as [number, number][][];
      const last = lines[lines.length - 1];
      setParked(last?.length ? last[last.length - 1]! : null);
    });
  }, []));
  const parkedOverlay = useMemo(() => (parked ? { head: parked } : undefined), [parked]);

  const latest = useRef(0);
  const load = useCallback(async (m: Mode, s: string) => {
    const req = ++latest.current;
    setError(''); setHint('');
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
      setSummary(rows.length === 0 ? 'Nobody owns a hex this month yet.' : `You own ${mine} of ${rows.length} hexes · last pilot to fly a hex owns it`);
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
    setSummary(rows.length === 0 ? 'No club hexes this month yet. Start or join a club in Profile.'
      : myClub ? `${myClub} holds ${mine.length} of ${rows.length} club hexes · darker = more armor`
      : `${rows.length} club hexes · join a club in Profile to add armor`);
  }, []);

  useFocusEffect(useCallback(() => { load(mode, season); }, [mode, season, load]));

  // Opting in is the pilot's choice (private by default); the worker then replays the months, so look again shortly after.
  const joinMaps = async () => {
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles').update({ competitive_opt_in: true }).eq('id', u.user!.id);
    if (e) { setError(e.message); return; }
    setOptIn(true);
    for (const wait of [1500, 4000, 8000]) setTimeout(() => load(mode, season), wait);
  };

  const lvl = explorerLevel(mode === 'personal' ? hexes.features.length : 0);
  const legend = (solid: boolean, color: string, label: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 18, height: 14, borderRadius: 3, backgroundColor: color + '55', borderWidth: 2, borderColor: color, borderStyle: solid ? 'solid' : 'dashed' }} />
      <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>{label}</Text>
    </View>
  );

  return (
    <Screen>
      <View style={{ flex: 1 }}>
        <HexMap hexes={hexes} padding={{ top: 120, bottom: 220 + barRoom, left: 40, right: 40 }}
          overlay={mode === 'personal' ? parkedOverlay : undefined}
          headMarker={mode === 'personal' && pilot && parked ? <AircraftAvatar testID="map-avatar" kind={avatarKind(pilot.emblem)} color={pilot.emblem.color} size={50} heading={0} /> : undefined}
          regions={regions} selectedRegion={region} onRegionPress={openRegion} focus={focus} />
        {/* Floating controls over the map. */}
        <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
          <Segmented testID="map-mode" value={mode} onChange={setMode} options={MODES} floating />
          {mode !== 'personal' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 10, marginTop: 8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => setSeason(shiftSeason(season, -1))} style={{ padding: 6 }}><Icon name="chevron-back" color={colors.accent} /></Pressable>
              <Text testID="map-season" style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{season}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Next month" disabled={season >= currentSeason()} onPress={() => setSeason(shiftSeason(season, 1))} style={{ padding: 6 }}><Icon name="chevron-forward" color={season >= currentSeason() ? colors.line : colors.accent} /></Pressable>
            </View>
          ) : null}
        </View>
        {/* The card at the bottom: what you're looking at, a legend, and what to do next. */}
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: barRoom }}>
          <Column>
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
                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.muted, marginTop: 10, letterSpacing: 0.6 }}>THIS WEEK (FROM MONDAY 00:00Z)</Text>
                {standings === null ? <Text style={{ color: colors.muted, marginTop: 4 }}>Loading…</Text>
                  : standings.length === 0 ? <Text style={{ color: colors.muted, marginTop: 4 }}>Nobody holds hexes here this week. Fly through to take the crown.</Text>
                  : standings.slice(0, 3).map((r) => (
                    <Text key={r.place + r.display_name} style={{ fontSize: 15, color: colors.text, marginTop: 4, fontWeight: r.is_me ? '800' : '500' }}>
                      {r.place}. {r.display_name}{r.is_me ? ' (you)' : ''} · {crownTitle(r.place, r.title_style)}
                    </Text>
                  ))}
                <Text style={{ fontSize: 12, color: colors.muted, marginTop: 8 }}>Crowned by hex-days held on the ranked map. A game area, not official airspace; the city and the CYYC control zone are in no region.</Text>
              </Card>
            ) : null}
            {sel ? null : <Card style={{ marginBottom: 12 }}>
              {mode === 'personal' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 }}>
                  <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: colors.accentText, fontSize: 22, fontWeight: '900' }}>{lvl.level}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text testID="hex-total" style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{summary}</Text>
                    <Text style={{ fontSize: 13, color: colors.muted, fontWeight: '600' }}>Explorer level {lvl.level} · {lvl.next - hexes.features.length} new hexes to level {lvl.level + 1}</Text>
                    <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.line, marginTop: 6 }}>
                      <View style={{ height: 6, borderRadius: 3, width: `${Math.round(lvl.progress * 100)}%`, backgroundColor: colors.accent }} />
                    </View>
                  </View>
                </View>
              ) : (
                <Text testID="hex-total" style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{summary}</Text>
              )}
              {mode === 'personal' && hexes.features.length === 0 ? (
                <Button testID="get-flights-in" title="How to get your flights in" icon="cloud-upload" onPress={() => router.push('/get-flights-in')} />
              ) : null}
              {mode !== 'personal' ? (
                <View style={{ flexDirection: 'row', gap: 16, marginTop: 8, flexWrap: 'wrap' }}>
                  {legend(true, colors.you, mode === 'club' ? 'Your club' : 'Yours')}
                  {legend(false, colors.rival, mode === 'club' ? 'Other clubs' : 'Other pilots')}
                  {mode === 'club' ? <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600' }}>Darker = more armor</Text> : null}
                </View>
              ) : null}
              {mode !== 'personal' && optIn === false ? (
                <View testID="opt-in-prompt" style={{ marginTop: 8 }}>
                  <P>You're not on the ranked and club maps yet, so your hexes don't show here. Other pilots would see your display name and emblem on the boards, never your tracks or registration. You can turn it off in Profile.</P>
                  <Button testID="join-maps" title="Put me on the ranked and club maps" icon="flag" onPress={joinMaps} />
                </View>
              ) : null}
              {hint && optIn ? <Text testID="map-hint" style={{ fontSize: 14, color: colors.text, marginTop: 8 }}>{hint}</Text> : null}
              {mode !== 'personal' ? <Text style={{ fontSize: 12, color: colors.muted, marginTop: 6 }}>Starts fresh on the 1st (Zulu). Only pilots who opted in appear.</Text> : null}
              <ErrorText>{error}</ErrorText>
            </Card>}
          </Column>
        </View>
      </View>
    </Screen>
  );
}
