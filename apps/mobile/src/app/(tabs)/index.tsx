import { gameConfig } from '@airspace/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { colors } from '../../brand';
import HexMap from '../../components/HexMap';
import { Button, ErrorText, Screen, Segmented } from '../../components/ui';
import { hexGeoJSON, ownedGeoJSON, type HexFeatures } from '../../lib/hexes';
import { supabase } from '../../lib/supabase';
import { currentSeason, shiftSeason } from '../../lib/time';

type Mode = 'personal' | 'ranked' | 'club';
const MODES: { value: Mode; label: string }[] = [
  { value: 'personal', label: 'Personal' },
  { value: 'ranked', label: 'Ranked' },
  { value: 'club', label: 'Club' },
];

/**
 * Three maps (Morgan's model):
 * - Personal: every hex you've ever flown over. Never fades, no points. Works with one user.
 * - Ranked: this month's owners. The last pilot to fly a hex (by flight time) owns it; resets monthly.
 * - Club: armor. Each club pilot adds 1, a rival pilot takes 1 off, never 0 once flown; resets monthly.
 */
export default function MyMap() {
  const [mode, setMode] = useState<Mode>('personal');
  const [season, setSeason] = useState(currentSeason());
  const [hexes, setHexes] = useState<HexFeatures>(hexGeoJSON([]));
  const [summary, setSummary] = useState('');
  const [error, setError] = useState('');
  // Why a ranked or club map might be empty: not opted in, no club, or club membership not started yet.
  const [optIn, setOptIn] = useState<boolean | null>(null);
  const [hint, setHint] = useState('');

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
      setSummary(cells.length === 0 ? 'No hexes yet. Upload a flight to start your map.' : `${cells.length} hexes flown`);
      return;
    }
    if (m === 'ranked') {
      const { data, error: e } = await supabase.rpc('competitive_map', { p_season: s }).select('cell::text, is_me');
      if (req !== latest.current) return;
      if (e) { setError(e.message); return; }
      const rows = (data ?? []) as unknown as { cell: string; is_me: boolean }[];
      const mine = rows.filter((r) => r.is_me).length;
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

  return (
    <Screen>
      <View style={{ paddingBottom: 8, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.line }}>
        <Segmented value={mode} onChange={setMode} options={MODES} />
        {mode !== 'personal' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16, marginTop: 6 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => setSeason(shiftSeason(season, -1))}><Text style={{ fontSize: 18, color: colors.accent, paddingHorizontal: 8 }}>‹</Text></Pressable>
            <Text testID="map-season" style={{ fontSize: 15, color: colors.text }}>{season}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Next month" disabled={season >= currentSeason()} onPress={() => setSeason(shiftSeason(season, 1))}><Text style={{ fontSize: 18, color: season >= currentSeason() ? colors.line : colors.accent, paddingHorizontal: 8 }}>›</Text></Pressable>
          </View>
        ) : null}
      </View>
      <View style={{ flex: 1 }}>
        <HexMap hexes={hexes} />
      </View>
      <View style={{ padding: 12, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.card }}>
        <Text testID="hex-total" style={{ fontSize: 15, color: colors.text }}>{summary}</Text>
        {mode !== 'personal' && optIn === false ? (
          <View testID="opt-in-prompt" style={{ marginBottom: 8 }}>
            <Text style={{ fontSize: 15, color: colors.text }}>You're not on the ranked and club maps yet, so your hexes don't show here. Other pilots would see your display name on the boards, never your tracks or registration. You can turn it off in Profile.</Text>
            <Button testID="join-maps" title="Put me on the ranked and club maps" onPress={joinMaps} />
          </View>
        ) : null}
        {hint && optIn ? <Text testID="map-hint" style={{ fontSize: 14, color: colors.text, marginTop: 4 }}>{hint}</Text> : null}
        {mode !== 'personal' ? <Text style={{ fontSize: 13, color: colors.muted, marginTop: 4 }}>Blue is yours, orange is someone else's. Starts fresh on the 1st (Zulu). Only pilots who opted in appear.</Text> : null}
        <ErrorText>{error}</ErrorText>
      </View>
    </Screen>
  );
}
