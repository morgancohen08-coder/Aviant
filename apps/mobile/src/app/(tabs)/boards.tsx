import { crownTitle, emblemOrDefault, gameConfig, seasonStatus, type TitleStyle } from '@airspace/core';
import PilotActions, { type Target } from '../../components/PilotActions';
import { useBlocks } from '../../lib/blocks';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { colors } from '../../theme';
import { Button, Card, Column, ErrorText, H, Icon, P, Screen, Segmented } from '../../components/ui';
import Emblem from '../../components/Emblem';
import ShareStory from '../../components/ShareStory';
import { useMyPilot } from '../../lib/pilot';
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
interface Standing { place: number; display_name: string; title_style: TitleStyle; score: number; is_me: boolean; emblem?: unknown; seed?: string }

export default function Boards() {
  const pilot = useMyPilot();
  const [board, setBoard] = useState<Board>('held');
  const [home, setHome] = useState<string | null>(null);
  const [style, setStyle] = useState<TitleStyle>('neutral');
  const [optIn, setOptIn] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [regions, setRegions] = useState<{ id: string; name: string; week: Standing[] }[]>([]);
  const [error, setError] = useState('');
  const [season, setSeason] = useState(currentSeason());

  // Only the latest request may fill the board: a slow answer for an earlier
  // board or month must not overwrite the one now on screen.
  const latest = useRef(0);
  const blocks = useBlocks();
  const [target, setTarget] = useState<Target | null>(null);
  const load = useCallback(async (b: Board) => {
    const req = ++latest.current;
    const stale = () => req !== latest.current;
    setError('');
    const { data: prof } = await supabase.from('profiles').select('home_airport, competitive_opt_in, title_style').single();
    if (stale()) return;
    setHome(prof?.home_airport ?? null); setOptIn(!!prof?.competitive_opt_in); setStyle((prof?.title_style as TitleStyle) ?? 'neutral');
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

  useFocusEffect(useCallback(() => { load(board); blocks.reload(); }, [board, load, blocks.reload]));
  const def = BOARDS.find((x) => x.value === board)!;
  const myRow = rows.find((r) => r.is_me);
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
        <Column>
        <Segmented scroll value={board} onChange={setBoard} options={BOARDS.map((b) => ({ value: b.value, label: b.label }))} />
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
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="ribbon" color={colors.fresh} /><H>{r.name} · this week</H></View>
              {r.week.length === 0 ? <P muted>Unclaimed this week.</P> : r.week.filter((s) => !s.seed || !blocks.seeds.has(s.seed)).map((s) => (
                <Pressable accessibilityRole="button" key={s.place} disabled={s.is_me || !s.seed} accessibilityLabel={`${s.display_name}: report or block`} onPress={() => s.seed && setTarget({ kind: 'pilot', seed: s.seed, name: s.display_name })} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
                  <Emblem emblem={emblemOrDefault(s.emblem, s.seed ?? s.display_name)} name={s.display_name} size={34} ring={colors.card} />
                  <Text style={{ flex: 1, fontSize: 15, color: colors.text, fontWeight: s.is_me ? '800' : '500' }}>
                    {crownTitle(s.place, s.title_style)} {s.display_name}{s.is_me ? ' (you)' : ''}
                  </Text>
                  <Text style={{ color: colors.muted, fontWeight: '700' }}>{Number(s.score).toFixed(1)} hex-days</Text>
                </Pressable>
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
            {rows.filter((r) => !(typeof r.seed === 'string' && blocks.seeds.has(r.seed))).map((r) => (
              <Pressable accessibilityRole="button" key={`${r.rank}-${r.display_name}`} testID="board-row" disabled={r.is_me}
                accessibilityLabel={r.is_me ? undefined : `${board === 'clubs' ? String(r.team_name) : r.display_name}: report${board === 'clubs' ? '' : ' or block'}`}
                onPress={() => setTarget(board === 'clubs' ? { kind: 'club', name: String(r.team_name) } : { kind: 'pilot', seed: String(r.seed), name: r.display_name })}
                style={{
                flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 8, marginHorizontal: -8,
                borderRadius: 12, backgroundColor: r.is_me ? colors.accentSoft : 'transparent',
              }}>
                <Text style={{ width: 30, textAlign: 'center', fontSize: 17, fontWeight: '900', color: r.rank <= 3 ? colors.text : colors.muted }}>{r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</Text>
                {board === 'clubs'
                  ? <View style={{ width: 34, height: 34, borderRadius: 8, backgroundColor: r.is_me ? colors.you : colors.rival, alignItems: 'center', justifyContent: 'center' }}><Icon name="shield" size={18} color="#FFFFFF" /></View>
                  : <Emblem emblem={emblemOrDefault(r.emblem, (r.seed as string) ?? r.display_name)} name={r.display_name} size={34} ring={colors.card} />}
                <Text style={{ flex: 1, color: colors.text, fontWeight: r.is_me ? '800' : '500', fontSize: 15 }}>{r.display_name}{r.is_me ? (board === 'clubs' ? ' (your club)' : ' (you)') : ''}</Text>
                <Text style={{ color: colors.text, fontWeight: '800' }}>{String(r[def.col!])} <Text style={{ color: colors.muted, fontWeight: '600' }}>{def.unit}</Text></Text>
              </Pressable>
            ))}
            {myRow && pilot ? <ShareStory testID="board-share" label={`Share your #${myRow.rank}`} story={{
              kind: 'rank',
              kicker: `${def.label} · ${board === 'clubs' ? 'all clubs' : home ?? ''} · ${season}`,
              headline: `#${myRow.rank}`,
              subtitle: board === 'clubs' ? `${myRow.display_name}` : myRow.rank <= 3 && board === 'crowns' ? crownTitle(myRow.rank, style) ?? def.label : def.label,
              stats: [{ label: def.unit ?? '', value: String(myRow[def.col!]) }, { label: 'pilots on the board', value: String(rows.length) }],
              pilot,
            }} /> : null}
          </Card>
        )}
        <PilotActions target={target} onClose={() => setTarget(null)} onBlocked={blocks.reload} />
        <Card><P muted>Tap a pilot or club to report a name or block a pilot. Seasons and days run on Zulu time. Points count fully for your first 4 airborne hours in any 12, then taper to zero at 5.</P></Card>
        </Column>
      </ScrollView>
    </Screen>
  );
}
