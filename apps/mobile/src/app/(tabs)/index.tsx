import { gameConfig } from '@airspace/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { colors } from '../../brand';
import HexMap from '../../components/HexMap';
import { ErrorText, Screen, Segmented } from '../../components/ui';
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

  const latest = useRef(0);
  const load = useCallback(async (m: Mode, s: string) => {
    const req = ++latest.current;
    setError('');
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
      return;
    }
    const { data, error: e } = await supabase.rpc('club_map', { p_season: s }).select('cell::text, team_name, armor, is_mine');
    if (req !== latest.current) return;
      if (e) { setError(e.message); return; }
    const rows = (data ?? []) as unknown as { cell: string; team_name: string; armor: number; is_mine: boolean | null }[];
    const max = gameConfig.clubs.maxArmor;
    setHexes(ownedGeoJSON(rows.map((r) => ({ cell: r.cell, mine: !!r.is_mine, opacity: 0.15 + 0.5 * (r.armor / max) }))));
    const mine = rows.filter((r) => r.is_mine);
    const myClub = mine[0]?.team_name;
    setSummary(rows.length === 0 ? 'No club hexes this month yet. Start or join a club in Profile.'
      : myClub ? `${myClub} holds ${mine.length} of ${rows.length} club hexes · darker = more armor`
      : `${rows.length} club hexes · join a club in Profile to add armor`);
  }, []);

  useFocusEffect(useCallback(() => { load(mode, season); }, [mode, season, load]));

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
        {mode !== 'personal' ? <Text style={{ fontSize: 13, color: colors.muted, marginTop: 4 }}>Blue is yours, orange is someone else's. Starts fresh on the 1st (Zulu). Only pilots who opted in appear.</Text> : null}
        <ErrorText>{error}</ErrorText>
      </View>
    </Screen>
  );
}
