import { crownTitle, gameConfig, seasonStatus, type TitleStyle } from '@airspace/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { colors } from '../../brand';
import { Button, Card, ErrorText, H, P, Screen, Segmented } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import { currentSeason, shiftSeason, today } from '../../lib/time';

type Board = 'held' | 'new' | 'distance' | 'airports' | 'crowns' | 'clubs' | 'regions';
const BOARDS: { value: Board; label: string; rpc?: string; col?: string; unit?: string }[] = [
  { value: 'held', label: 'Hex-days held', rpc: 'leaderboard_held', col: 'hex_days', unit: 'hex-days' },
  { value: 'new', label: 'New hexes', rpc: 'leaderboard_new', col: 'new_hexes', unit: 'new' },
  { value: 'distance', label: 'Distance', rpc: 'leaderboard_distance', col: 'distance_points', unit: 'pts' },
  { value: 'airports', label: 'New airports', rpc: 'leaderboard_airports', col: 'new_airports', unit: 'airports' },
  { value: 'crowns', label: 'Crowns', rpc: 'leaderboard_crowns', col: 'bonus', unit: 'pts' },
  { value: 'clubs', label: 'Clubs', rpc: 'leaderboard_clubs', col: 'hexes', unit: 'hexes' },
  { value: 'regions', label: 'Regions' },
];

interface Row { rank: number; display_name: string; is_me: boolean; [k: string]: unknown }
interface Standing { place: number; display_name: string; title_style: TitleStyle; score: number; is_me: boolean }

export default function Boards() {
  const [board, setBoard] = useState<Board>('held');
  const [home, setHome] = useState<string | null>(null);
  const [optIn, setOptIn] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [regions, setRegions] = useState<{ id: string; name: string; week: Standing[] }[]>([]);
  const [error, setError] = useState('');
  const [season, setSeason] = useState(currentSeason());

  // Only the latest request may fill the board: a slow answer for an earlier
  // board or month must not overwrite the one now on screen.
  const latest = useRef(0);
  const load = useCallback(async (b: Board) => {
    const req = ++latest.current;
    const stale = () => req !== latest.current;
    setError('');
    const { data: prof } = await supabase.from('profiles').select('home_airport, competitive_opt_in').single();
    if (stale()) return;
    setHome(prof?.home_airport ?? null); setOptIn(!!prof?.competitive_opt_in);
    if (b === 'regions') {
      const out = [];
      for (const r of gameConfig.regions.areas) {
        const { data, error: e } = await supabase.rpc('region_standings', { p_kind: 'area', p_id: r.id, p_period: 'week', p_date: today() });
        if (e) { setError(e.message); break; }
        out.push({ id: r.id, name: r.name, week: (data as Standing[]).slice(0, 3) });
      }
      if (!stale()) setRegions(out);
      return;
    }
    const def = BOARDS.find((x) => x.value === b)!;
    if (b === 'clubs') {
      // Clubs compete everywhere, not per home airport.
      const { data, error: e } = await supabase.rpc('leaderboard_clubs', { p_season: season });
      if (stale()) return;
      if (e) setError(e.message);
      else setRows((data as (Row & { team_name: string; is_mine: boolean })[]).map((r) => ({ ...r, display_name: `${r.team_name} (${r.members} pilots, armor ${r.armor})`, is_me: r.is_mine })));
      return;
    }
    if (!prof?.home_airport) { setRows([]); return; }
    const { data, error: e } = await supabase.rpc(def.rpc!, { p_airport: prof.home_airport, p_season: season });
    if (stale()) return;
    if (e) setError(e.message); else setRows(data as Row[]);
  }, [season]);

  useFocusEffect(useCallback(() => { load(board); }, [board, load]));
  const def = BOARDS.find((x) => x.value === board)!;
  const status = seasonStatus(season, Date.now());
  // Set by `npm run try`, whose local worker keeps every month open for testing.
  const testingOpen = process.env.EXPO_PUBLIC_ALL_SEASONS_OPEN === '1';
  const seasonNote = testingOpen ? 'Testing mode: every month stays open, so older flights still count.'
    : status.state === 'open' ? 'This month. Standings start fresh on the 1st (Zulu).'
    : status.state === 'grace' ? `Last month. Late uploads still count until ${status.lastUploadDay} 23:59Z, then the standings are final.`
    : status.state === 'final' ? 'Final standings.' : '';

  return (
    <Screen>
      <ScrollView>
        <Segmented value={board} onChange={setBoard} options={BOARDS.map((b) => ({ value: b.value, label: b.label }))} />
        {board !== 'regions' ? (
          <View style={{ flexDirection: 'row', gap: 8, marginHorizontal: 16 }}>
            <View style={{ flex: 1 }}><Button title="‹ Previous month" kind="plain" onPress={() => setSeason(shiftSeason(season, -1))} /></View>
            <View style={{ flex: 1 }}><Button title="Next month ›" kind="plain" onPress={() => setSeason(shiftSeason(season, 1))} disabled={season >= currentSeason()} /></View>
          </View>
        ) : null}
        {!optIn ? <Card><P muted>You're not on the boards. Turn on "Show me on the competitive map" in Profile to join. Your personal map works either way.</P></Card> : null}
        <ErrorText>{error}</ErrorText>
        {board === 'regions' ? (
          regions.map((r) => (
            <Card key={r.id}>
              <H>{r.name} · this week</H>
              {r.week.length === 0 ? <P muted>Unclaimed this week.</P> : r.week.map((s) => (
                <Text key={s.place} style={{ fontSize: 15, color: colors.text, fontWeight: s.is_me ? '700' : '400' }}>
                  {crownTitle(s.place, s.title_style)} {s.display_name} · {Number(s.score).toFixed(1)} pts
                </Text>
              ))}
            </Card>
          ))
        ) : (
          <Card>
            <H>{def.label} · {board === 'clubs' ? 'all clubs' : home ?? 'no home airport'} · {season}</H>
            {seasonNote ? <Text testID="season-note" style={{ color: colors.muted, marginBottom: 6 }}>{seasonNote}</Text> : null}
            {board === 'held' ? <P muted>One hex owned for one day is one hex-day, counted by flight time. Hold hexes longest to win.</P> : null}
            {board === 'clubs' ? <P muted>Hexes your club holds on the club map this month. Each pilot adds a layer of armor (up to {gameConfig.clubs.maxArmor}).</P> : null}
            {!home && board !== 'clubs' ? <P muted>Set your home airport in Profile to see your airport's boards.</P> : null}
            {(home || board === 'clubs') && rows.length === 0 ? <P muted>Nobody on this board yet this month.</P> : null}
            {rows.map((r) => (
              <View key={`${r.rank}-${r.display_name}`} testID="board-row" style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderColor: colors.line }}>
                <Text style={{ color: colors.text, fontWeight: r.is_me ? '700' : '400' }}>{r.rank}. {r.display_name}{r.is_me ? (board === 'clubs' ? ' (your club)' : ' (you)') : ''}</Text>
                <Text style={{ color: colors.muted }}>{String(r[def.col!])} {def.unit}</Text>
              </View>
            ))}
          </Card>
        )}
        <Card><P muted>Seasons and days run on Zulu time. Points count fully for your first 4 airborne hours in any 12, then taper to zero at 5.</P></Card>
      </ScrollView>
    </Screen>
  );
}
