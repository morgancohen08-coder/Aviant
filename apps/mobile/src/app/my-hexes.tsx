/**
 * My hexes (Morgan): your ranked month. Hexes held now, hex-days so far, your
 * place on the month's hex-days board, a bar for each Zulu day's hex-days, and
 * the hexes you recently gained and lost (never who took them). Months step
 * back with ‹ ›. From `my_hexes(season)` on the server.
 */
import { compactNumber } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Rect, Svg } from 'react-native-svg';
import { Button, Card, Column, ErrorText, Icon, Loading, P, Screen, Section, TopBar } from '../components/ui';
import { supabase } from '../lib/supabase';
import { colors, space, type } from '../theme';
import { locale, t, tn } from '../lib/i18n';

interface Day { day: string; hex_days: number; held: number }
interface Recent { kind: 'gained' | 'lost'; day: string; hexes: number; region: string | null }
interface MyHexes {
  season: string; opted_in: boolean; held_now: number; held_in_regions: number; hex_days: number;
  place: number | null; pilots: number; days: Day[]; recent: Recent[];
}

const thisSeason = () => new Date().toISOString().slice(0, 7);
const shift = (season: string, by: number) => {
  const d = new Date(Date.UTC(Number(season.slice(0, 4)), Number(season.slice(5)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
};
const monthName = (season: string) => new Date(`${season}-01T00:00:00Z`).toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDay = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(locale(), { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmt = (n: number) => compactNumber(n);

export default function MyHexesScreen() {
  const [season, setSeason] = useState(thisSeason);
  const [data, setData] = useState<MyHexes | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<number | null>(null);

  const load = useCallback((s: string) => {
    setError('');
    supabase.rpc('my_hexes', { p_season: s }).then(({ data: d, error: e }) => {
      if (e) { setError(e.message); return; }
      setData(d as MyHexes); setPicked(null);
    });
  }, []);
  useFocusEffect(useCallback(() => { load(season); }, [load, season]));

  const join = async () => {
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles').update({ competitive_opt_in: true }).eq('id', u.user!.id);
    if (e) { setError(e.message); return; }
    // The worker replays your flights onto the ranked map; look again as it does.
    for (const wait of [0, 2000, 6000]) setTimeout(() => load(season), wait);
  };

  const current = season === thisSeason();
  return (
    <Screen>
      <TopBar title={t('My hexes')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
        <Column>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, marginTop: space.lg }}>
            <Pressable testID="month-prev" accessibilityRole="button" accessibilityLabel={t('Previous month')} onPress={() => { setData(null); setSeason(shift(season, -1)); }} style={{ padding: 12 }}>
              <Icon name="chevron-back" color={colors.accent} />
            </Pressable>
            <Text testID="month-name" style={[type.h, { color: colors.text, minWidth: 160, textAlign: 'center' }]}>{monthName(season)}</Text>
            <Pressable testID="month-next" accessibilityRole="button" accessibilityLabel={t('Next month')} accessibilityState={{ disabled: current }} disabled={current}
              onPress={() => { setData(null); setSeason(shift(season, 1)); }} style={{ padding: 12, opacity: current ? 0.3 : 1 }}>
              <Icon name="chevron-forward" color={colors.accent} />
            </Pressable>
          </View>
          <ErrorText>{error}</ErrorText>
          {!data ? <Loading /> : !data.opted_in ? (
            <Card testID="my-hexes-join">
              <P>{t("You're not on the ranked map yet.")}</P>
              <Button testID="my-hexes-join-button" title={t('Put me on the ranked and club maps')} icon="flag" onPress={join} />
            </Card>
          ) : (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginHorizontal: space.lg, marginTop: space.lg }}>
                <Stat testID="stat-held" label={t('Hexes held')} value={fmt(data.held_now)} note={data.held_in_regions ? t('{n} in regions', { n: data.held_in_regions }) : undefined} />
                <Stat testID="stat-hex-days" label={t('Hex-days')} value={fmt(data.hex_days)} note={current && data.held_now ? t('+{n} a day', { n: fmt(data.held_now) }) : undefined} />
                <Stat testID="stat-place" label={t('Place')} value={data.place ? `#${data.place}` : '–'} note={data.pilots ? t('of {n}', { n: data.pilots }) : undefined} />
              </View>
              <Section title={t('Hex-days by day')}>
                <Card>
                  <DayBars days={data.days} picked={picked} onPick={setPicked} />
                  <Text testID="day-readout" style={[type.small, { color: colors.muted, marginTop: space.md, textAlign: 'center' }]}>
                    {picked !== null && data.days[picked]
                      ? t('{day}: {n} hex-days, {held} held at day end', { day: shortDay(data.days[picked]!.day), n: fmt(data.days[picked]!.hex_days), held: data.days[picked]!.held })
                      : ' '}
                  </Text>
                </Card>
              </Section>
              <Section title={t('Recent')}>
                <Card testID="my-hexes-recent">
                  {data.recent.length ? data.recent.map((r, i) => (
                    <View key={`${r.kind}-${r.day}-${r.region ?? ''}-${i}`} testID={`recent-${r.kind}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
                      <Icon name={r.kind === 'gained' ? 'add-circle' : 'remove-circle'} color={r.kind === 'gained' ? colors.ok : colors.muted} />
                      <Text style={{ flex: 1, fontSize: 15, color: colors.text }}>
                        {r.kind === 'gained'
                          ? (r.region ? tn(r.hexes, 'Gained {n} hex in {region}', 'Gained {n} hexes in {region}', { region: r.region }) : tn(r.hexes, 'Gained {n} hex', 'Gained {n} hexes'))
                          : (r.region ? tn(r.hexes, 'Lost {n} hex in {region}', 'Lost {n} hexes in {region}', { region: r.region }) : tn(r.hexes, 'Lost {n} hex', 'Lost {n} hexes'))}
                      </Text>
                      <Text style={[type.small, { color: colors.muted }]}>{shortDay(r.day)}</Text>
                    </View>
                  )) : <P muted>{t('No hexes this month.')}</P>}
                </Card>
              </Section>
            </>
          )}
        </Column>
      </ScrollView>
    </Screen>
  );
}

function Stat({ label, value, note, testID }: { label: string; value: string; note?: string; testID?: string }) {
  return (
    <View testID={testID} style={{ flexGrow: 1, flexBasis: 100, padding: space.md, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, alignItems: 'center' }}>
      <Text style={[type.small, { color: colors.muted, fontWeight: '700' }]}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[type.number, { fontSize: 28, fontWeight: '900', color: colors.text, marginTop: 2 }]}>{value}</Text>
      {note ? <Text numberOfLines={1} style={[type.small, { color: colors.muted }]}>{note}</Text> : <Text style={type.small}> </Text>}
    </View>
  );
}

/** One thin bar per Zulu day, rounded at the top and anchored to the baseline; tap one to read it. */
function DayBars({ days, picked, onPick }: { days: Day[]; picked: number | null; onPick: (i: number) => void }) {
  const [width, setWidth] = useState(0);
  const height = 120;
  const max = Math.max(1, ...days.map((d) => Number(d.hex_days)));
  const slot = days.length ? width / days.length : 0;
  const bar = Math.max(2, slot - 2);
  return (
    <View testID="day-bars" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
      {width ? (
        <Svg width={width} height={height}>
          <Rect x={0} y={height - 1} width={width} height={1} fill={colors.line} />
          {days.map((d, i) => {
            const h = Number(d.hex_days) > 0 ? Math.max(3, (Number(d.hex_days) / max) * (height - 8)) : 0;
            return h ? <Rect key={d.day} x={i * slot + 1} y={height - 1 - h} width={bar} height={h} rx={Math.min(4, bar / 2)} fill={colors.accent} opacity={picked === null || picked === i ? 1 : 0.45} /> : null;
          })}
        </Svg>
      ) : null}
      {/* Tap targets wider than the bars: the whole column. */}
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, flexDirection: 'row' }}>
        {days.map((d, i) => (
          <Pressable key={d.day} accessibilityRole="button" accessibilityLabel={t('{day}: {n} hex-days', { day: shortDay(d.day), n: fmt(d.hex_days) })} onPress={() => onPick(i)} style={{ flex: 1 }} />
        ))}
      </View>
    </View>
  );
}
