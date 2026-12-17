/**
 * Leaderboards: Ranked (pilots) and Club, by category and period
 * (last 7 days, this month in Zulu time, all time), plus this week's region crowns.
 *
 * Safety (principles 1 and 4): no board ranks hours. t('Days flown') counts one per
 * Zulu day and t('Distance') is the tapered, class-weighted distance, so long days
 * never pull ahead.
 */
import { compactNumber, distanceKm, emblemOrDefault, gameConfig } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Emblem from '../../components/Emblem';
import PilotActions, { type Target } from '../../components/PilotActions';
import ShareStory from '../../components/ShareStory';
import { Button, Card, Column, ErrorText, H, Icon, P, Screen, Segmented, type IconName } from '../../components/ui';
import FilterPicker from '../../components/FilterPicker';
import { useBlocks } from '../../lib/blocks';
import { useHomeSpot } from '../../lib/daylight';
import { HOME_VIEW } from '../../lib/hexes';
import { useMyPilot } from '../../lib/pilot';
import { supabase } from '../../lib/supabase';
import { today } from '../../lib/time';
import { colors, radius, space, type } from '../../theme';
import { N_, t, tn } from '../../lib/i18n';

type BoardKind = 'pilots' | 'clubs' | 'regions';
type Category = 'hex_days' | 'new_hexes' | 'airports' | 'distance' | 'days_flown' | 'crowns';
type Period = '7d' | 'month' | 'all';
type Scope = 'home' | 'all' | 'following';

const CATEGORIES: { value: Category; label: string; clubLabel?: string; unit: string; icon: IconName; note: string; pilotsOnly?: boolean }[] = [
  { value: 'hex_days', label: N_('Hex-days held'), clubLabel: N_('Hexes held'), unit: N_('hex-days'), icon: 'flag', note: N_('One hex owned for one day is one hex-day, counted by flight time. Hold hexes longest to win.') },
  { value: 'new_hexes', label: N_('New hexes'), unit: N_('new'), icon: 'sparkles', note: N_('Hexes flown for the first time ever.') },
  { value: 'airports', label: N_('New airports'), unit: N_('airports'), icon: 'ribbon', note: N_('Airports landed at or departed from for the first time. Touch-and-goes never count.') },
  { value: 'distance', label: N_('Distance'), unit: N_('pts'), icon: 'navigate', note: N_('Distance points, weighted by aircraft class. They taper to zero after 4 to 5 airborne hours in any 12, so long days don\'t pull ahead.') },
  { value: 'days_flown', label: N_('Days flown'), unit: N_('days'), icon: 'calendar', note: N_('One per Zulu day with a flight, however long the day. Flying often beats flying long.') },
  { value: 'crowns', label: N_('Crowns'), unit: N_('pts'), icon: 'trophy', note: N_('Weekly region crowns: 3, 2 and 1 points for the top three where at least two pilots competed.'), pilotsOnly: true },
];
const PERIODS: { value: Period; label: string }[] = [
  { value: '7d', label: N_('7 days') }, { value: 'month', label: N_('This month') }, { value: 'all', label: N_('All time') },
];

interface Row { rank: number; name: string; value: number; is_me: boolean; emblem: unknown; seed: string | null; members: number | null }
interface Standing { place: number; display_name: string; score: number; is_me: boolean; emblem?: unknown; seed?: string }

const MEDAL = ['#E8B10A', '#A7B0BE', '#C7834A'];

/** How many unclaimed region names to list, nearest first. */
const UNCLAIMED_NAMES = 60;

export default function Leaderboards() {
  const pilot = useMyPilot();
  const blocks = useBlocks();
  const [kind, setKind] = useState<BoardKind>('pilots');
  const [category, setCategory] = useState<Category>('hex_days');
  const [period, setPeriod] = useState<Period>('month');
  const [scope, setScopeState] = useState<Scope>('home');
  // Without a home airport, "near me" is empty: start on Everyone until the pilot picks.
  const scopePicked = useRef(false);
  const setScope = (s: Scope) => { scopePicked.current = true; setScopeState(s); };
  const [home, setHome] = useState<string | null>(null);
  const [optIn, setOptIn] = useState(true);
  // Rows remember which board they belong to, so a stale list never shows under a new heading.
  const [result, setResult] = useState<{ key: string; rows: Row[] }>({ key: '', rows: [] });
  const [showUnclaimed, setShowUnclaimed] = useState(false);
  const [regions, setRegions] = useState<{ id: string; name: string; lat: number; lon: number; week: Standing[] }[]>([]);
  // Unclaimed names: the nearest to the pilot's home airport (Springbank without one).
  const homeSpot = useHomeSpot();
  const near = homeSpot ?? { lat: HOME_VIEW.lat, lon: HOME_VIEW.lon };
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const cats = CATEGORIES.filter((c) => kind !== 'clubs' || !c.pilotsOnly)
    .map((c) => ({ ...c, label: t(c.label), clubLabel: c.clubLabel && t(c.clubLabel), unit: t(c.unit), note: t(c.note) }));
  const cat = cats.find((c) => c.value === category) ?? cats[0]!;
  // Crowns are weekly bonuses added up by month, so they have no 7-day board.
  const allPeriods = PERIODS.map((p) => ({ ...p, label: t(p.label) }));
  const periods = cat.value === 'crowns' ? allPeriods.filter((p) => p.value !== '7d') : allPeriods;
  const per = periods.some((p) => p.value === period) ? period : 'month';

  // Only the latest request may fill the board: a slow answer for an earlier choice is dropped.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const req = ++latest.current;
    setError(''); setLoading(true);
    const { data: prof } = await supabase.from('profiles').select('home_airport, competitive_opt_in').single();
    if (req !== latest.current) return;
    setHome(prof?.home_airport ?? null); setOptIn(!!prof?.competitive_opt_in);
    if (!prof?.home_airport && scope === 'home' && !scopePicked.current && kind === 'pilots') { scopePicked.current = true; setScopeState('all'); return; }
    if (kind === 'regions') {
      // Every region's top three in one call, then claimed ones first, alphabetically.
      const { data, error: e } = await supabase.rpc('region_leaders', { p_period: 'week', p_date: today() });
      if (req !== latest.current) return;
      if (e) setError(e.message);
      const rows = (data ?? []) as (Standing & { region_id: string })[];
      const byRegion = new Map<string, typeof rows>();
      for (const x of rows) byRegion.set(x.region_id, [...(byRegion.get(x.region_id) ?? []), x]);
      const out = gameConfig.regions.areas.map((r) => ({ id: r.id, name: r.name, lat: r.lat, lon: r.lon, week: byRegion.get(r.id) ?? [] }));
      out.sort((a, b) => Number(b.week.length > 0) - Number(a.week.length > 0) || a.name.localeCompare(b.name));
      if (req === latest.current) { setRegions(out); setLoading(false); }
      return;
    }
    const { data, error: e } = await supabase.rpc('leaderboard', {
      p_board: kind, p_category: cat.value, p_period: per, p_scope: kind === 'clubs' ? 'all' : scope,
    });
    if (req !== latest.current) return;
    setLoading(false);
    const key = `${kind}|${cat.value}|${per}|${scope}`;
    if (e) { setError(e.message); setResult({ key, rows: [] }); } else setResult({ key, rows: data as Row[] });
  }, [kind, cat.value, per, scope]);
  const rows = result.key === `${kind}|${cat.value}|${per}|${scope}` ? result.rows : [];

  useFocusEffect(useCallback(() => { load(); blocks.reload(); }, [load, blocks.reload]));

  const visible = rows.filter((r) => !(r.seed && blocks.seeds.has(r.seed)));
  const podium = visible.filter((r) => r.rank <= 3).slice(0, 3);
  const rest = visible.filter((r) => !podium.includes(r));
  const mine = visible.find((r) => r.is_me);
  const unit = cat.unit;
  const label = kind === 'clubs' ? cat.clubLabel ?? cat.label : cat.label;
  const periodLabel = allPeriods.find((p) => p.value === per)!.label;
  // Short numbers (12.3k) so a big month fits the podium and rows on a phone.
  const fmt = (v: number) => compactNumber(v);
  const open = (r: Row) => setTarget(kind === 'clubs' ? { kind: 'club', name: r.name } : { kind: 'pilot', seed: String(r.seed), name: r.name });

  const avatar = (r: Row, size: number) => kind === 'clubs'
    ? <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: r.is_me ? colors.you : colors.rival, alignItems: 'center', justifyContent: 'center' }}><Icon name="shield" size={size * 0.5} color="#FFFFFF" /></View>
    : <Emblem emblem={emblemOrDefault(r.emblem, r.seed ?? r.name)} name={r.name} size={size} ring={colors.card} />;

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
        <Column>
          <View style={{ paddingHorizontal: space.lg, paddingTop: space.lg }}>
            <Pressable testID="find-pilots" accessibilityRole="button" accessibilityLabel={t('Find pilots')} onPress={() => router.push('/pilots')}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 12, paddingHorizontal: space.md, borderRadius: radius.pill,
                backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.75 : 1 })}>
              <Icon name="search" size={18} color={colors.muted} />
              <Text style={{ color: colors.muted, fontSize: 16, flex: 1 }}>{t('Find pilots')}</Text>
              <Icon name="people-outline" size={18} color={colors.accent} />
            </Pressable>
            <Segmented testID="board-kind" value={kind} onChange={setKind} options={[
              { value: 'pilots', label: t('Ranked'), icon: 'trophy' },
              { value: 'clubs', label: t('Club'), icon: 'shield' },
              { value: 'regions', label: t('Regions'), icon: 'ribbon' },
            ]} />
          </View>
          {kind !== 'regions' ? (
            <>
              {/* One main choice (what's ranked) and two small ones (when, who), each a tap away in a sheet. */}
              <View style={{ paddingHorizontal: space.lg, marginTop: space.lg, gap: space.md }}>
                <FilterPicker big testID="board-category" title={t('Board')} value={cat.value} onChange={setCategory}
                  options={cats.map((c) => ({ value: c.value, label: kind === 'clubs' ? c.clubLabel ?? c.label : c.label, icon: c.icon }))} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                  <FilterPicker testID="board-time" title={t('Time')} value={per} onChange={setPeriod}
                    options={periods.map((p) => ({ ...p, icon: 'time-outline' as const }))} />
                  {kind === 'pilots' ? (
                    <FilterPicker testID="board-scope" title={t('Pilots')} value={scope} onChange={setScope} options={[
                      { value: 'home', label: home ? t('Near {code}', { code: home }) : t('My airport'), icon: 'location' },
                      { value: 'all', label: t('Everyone'), icon: 'globe' },
                      { value: 'following', label: t('Following'), icon: 'people' },
                    ]} />
                  ) : null}
                </View>
              </View>
            </>
          ) : null}

          {!optIn ? <Card><P muted>{t("You're not on the boards yet.")}</P><Button testID="boards-open-settings" kind="plain" icon="settings-outline" title={t('Open Settings')} onPress={() => router.push('/settings')} /></Card> : null}
          {kind === 'pilots' && scope === 'home' && !home ? <Card><P muted>{t('No home airport set.')}</P><Button testID="boards-set-home" kind="plain" icon="location" title={t('Set home airport')} onPress={() => router.push('/settings')} /></Card> : null}
          <ErrorText>{error}</ErrorText>

          {kind === 'regions' ? (
            <>
            {regions.filter((r) => r.week.length > 0).map((r) => (
              <Card key={r.id}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><Icon name="ribbon" color={colors.fresh} /><H>{t('{name} · this week', { name: r.name })}</H></View>
                {r.week.filter((s) => !s.seed || !blocks.seeds.has(s.seed)).map((s) => (
                  <Pressable accessibilityRole="button" key={s.place} disabled={s.is_me || !s.seed} accessibilityLabel={t('{name}: report or block', { name: s.display_name })}
                    onPress={() => s.seed && setTarget({ kind: 'pilot', seed: s.seed, name: s.display_name })}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
                    <Emblem emblem={emblemOrDefault(s.emblem, s.seed ?? s.display_name)} name={s.display_name} size={38} ring={colors.card} />
                    <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: 15, color: colors.text, fontWeight: s.is_me ? '800' : '500' }}>
                      #{s.place} {s.display_name}{s.is_me ? t(' (you)') : ''}
                    </Text>
                    <Text numberOfLines={1} style={{ flexShrink: 0, color: colors.muted, fontWeight: '700' }}>{t('{n} hex-days', { n: compactNumber(s.score) })}</Text>
                  </Pressable>
                ))}
              </Card>
            ))}
            {regions.some((r) => r.week.length === 0) ? (
              <Card testID="unclaimed-regions">
                <H>{t('Unclaimed this week · {n}', { n: regions.filter((r) => r.week.length === 0).length })}</H>
                {showUnclaimed
                  ? <P muted>{regions.filter((r) => r.week.length === 0).sort((a, b) => distanceKm(near, a) - distanceKm(near, b)).slice(0, UNCLAIMED_NAMES).map((r) => r.name).join(', ')}</P>
                  : <Button title={t('Show names near you')} kind="plain" icon="list" onPress={() => setShowUnclaimed(true)} />}
              </Card>
            ) : null}
            </>
          ) : (
            <>
              <Card testID="board">
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <H>{label}</H>
                  <Text testID="board-period" style={{ color: colors.muted, fontWeight: '700', marginBottom: space.md }}>{periodLabel}</Text>
                </View>
                {!loading && visible.length === 0 ? <P muted>{per === '7d' ? t('Nobody on this board yet this week.') : per === 'month' ? t('Nobody on this board yet this month.') : t('Nobody on this board yet.')}</P> : null}

                {podium.length ? (
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: space.md, marginTop: space.sm, marginBottom: space.lg }}>
                    {[podium[1], podium[0], podium[2]].map((r, i) => r ? (
                      <Pressable key={`${r.rank}-${r.name}`} testID="board-row" accessibilityRole="button" disabled={r.is_me}
                        accessibilityLabel={r.is_me ? t('{name} (you)', { name: r.name }) : kind === 'clubs' ? t('{name}: report', { name: r.name }) : t('{name}: report or block', { name: r.name })}
                        onPress={() => open(r)}
                        style={{ flex: 1, alignItems: 'center', gap: space.sm, paddingTop: space.md, paddingBottom: space.md, borderRadius: radius.button,
                          backgroundColor: r.is_me ? colors.accentSoft : colors.raised, minHeight: i === 1 ? 190 : 160 }}>
                        <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: MEDAL[r.rank - 1] ?? colors.line, alignItems: 'center', justifyContent: 'center' }}>
                          <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>{r.rank}</Text>
                        </View>
                        {avatar(r, i === 1 ? 64 : 50)}
                        <Text numberOfLines={2} style={{ textAlign: 'center', fontWeight: '800', color: colors.text, paddingHorizontal: space.xs }}>{r.name}{r.is_me ? t(' (you)') : ''}</Text>
                        <View style={{ alignItems: 'center', alignSelf: 'stretch', paddingHorizontal: space.xs }}>
                          <Text testID="podium-value" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[type.number, { fontWeight: '900', fontSize: 18, color: colors.accent }]}>{fmt(r.value)}</Text>
                          <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted, fontWeight: '700' }}>{unit}</Text>
                        </View>
                      </Pressable>
                    ) : <View key={`empty-${i}`} style={{ flex: 1 }} />)}
                  </View>
                ) : null}

                {rest.map((r) => (
                  <Pressable key={`${r.rank}-${r.name}`} testID="board-row" accessibilityRole="button" disabled={r.is_me}
                    accessibilityLabel={r.is_me ? t('{name} (you)', { name: r.name }) : kind === 'clubs' ? t('{name}: report', { name: r.name }) : t('{name}: report or block', { name: r.name })}
                    onPress={() => open(r)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.md, marginHorizontal: -space.sm,
                      borderRadius: radius.button, backgroundColor: r.is_me ? colors.accentSoft : 'transparent' }}>
                    <Text style={[type.number, { width: 28, textAlign: 'center', fontSize: 16, fontWeight: '800', color: colors.muted }]}>{r.rank}</Text>
                    {avatar(r, 38)}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ color: colors.text, fontWeight: r.is_me ? '800' : '600', fontSize: 15 }}>{r.name}{r.is_me ? t(' (you)') : ''}</Text>
                      {kind === 'clubs' && r.members != null ? <Text style={{ color: colors.muted, fontSize: 13 }}>{tn(r.members, '{n} pilot', '{n} pilots')}</Text> : null}
                    </View>
                    <View style={{ flexShrink: 0, alignItems: 'flex-end' }}>
                      <Text numberOfLines={1} style={[type.number, { color: colors.text, fontWeight: '800', fontSize: 15 }]}>{fmt(r.value)}</Text>
                      <Text numberOfLines={1} style={{ color: colors.muted, fontWeight: '600', fontSize: 12 }}>{unit}</Text>
                    </View>
                  </Pressable>
                ))}

                {mine && pilot ? <ShareStory testID="board-share" label={t('Share your #{rank}', { rank: mine.rank })} story={{
                  kind: 'rank',
                  kicker: `${label} · ${periodLabel}`,
                  headline: `#${mine.rank}`,
                  subtitle: kind === 'clubs' ? mine.name : scope === 'home' && home ? t('Near {code}', { code: home }) : scope === 'following' ? t('Me and pilots I follow') : t('Everyone'),
                  stats: [{ label: unit, value: fmt(mine.value) }, { label: kind === 'clubs' ? t('clubs on the board') : t('pilots on the board'), value: String(visible.length) }],
                  pilot,
                }} /> : null}
              </Card>
            </>
          )}
          <PilotActions target={target} onClose={() => setTarget(null)} onBlocked={blocks.reload} />
        </Column>
      </ScrollView>
    </Screen>
  );
}
