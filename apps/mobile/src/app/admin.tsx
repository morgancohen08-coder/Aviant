/**
 * Private stats (operator only, Morgan): accounts, sign-ups, active pilots,
 * flights, ADS-B results, posts and the work queue. Counts only, never names,
 * emails, registrations or places. `admin_stats()` refuses anyone not in
 * public.admins, so typing /admin gets nobody else anything. One request per
 * open or refresh; no polling.
 */
import { compactNumber } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Rect, Svg } from 'react-native-svg';
import { Button, Card, Column, ErrorText, Loading, P, Screen, Section, TopBar } from '../components/ui';
import { supabase } from '../lib/supabase';
import { colors, space, type } from '../theme';
import { locale, t } from '../lib/i18n';

type Counts = Record<string, number>;
interface Day { day: string; signups: number; flights: number }
interface Stats {
  generated_at: string;
  users: Counts; active: Counts; flights: Counts; adsb: Counts; social: Counts; jobs: Counts;
  daily: Day[];
}

const shortDay = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(locale(), { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmt = (n: number | undefined) => compactNumber(Number(n ?? 0));

export default function AdminScreen() {
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    const { data: d, error: e } = await supabase.rpc('admin_stats');
    setBusy(false);
    if (e) { setError(/Only admins/.test(e.message) ? t('Not available.') : e.message); return; }
    setError(''); setData(d as Stats);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const back = () => (router.canGoBack() ? router.back() : router.replace('/profile'));
  const u = data?.users ?? {}, a = data?.active ?? {}, f = data?.flights ?? {}, v = data?.adsb ?? {}, s = data?.social ?? {}, j = data?.jobs ?? {};

  return (
    <Screen>
      <TopBar title={t('Stats')} onBack={back} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }} refreshControl={<RefreshControl refreshing={busy && !!data} onRefresh={load} />}>
        <Column>
          {!data ? (
            error ? <Card><ErrorText>{error}</ErrorText><Button title={t('Back')} kind="plain" onPress={back} /></Card> : <Loading />
          ) : (
            <>
              <Section title={t('Accounts')}>
                <Grid>
                  <Stat testID="admin-users" label={t('Total')} value={fmt(u.total)} />
                  <Stat label={t('Last 24 h')} value={fmt(u.last_24h)} />
                  <Stat label={t('Today (Z)')} value={fmt(u.today)} />
                  <Stat label={t('7 days')} value={fmt(u.last_7d)} />
                  <Stat label={t('30 days')} value={fmt(u.last_30d)} />
                  <Stat label={t('Set up')} value={fmt(u.onboarded)} />
                </Grid>
              </Section>

              <Section title={t('Sign-ups per day (Z)')}>
                <Card><Bars days={data.daily} pick="signups" unit="sign-ups" /></Card>
              </Section>

              <Section title={t('Active pilots')}>
                <Grid>
                  <Stat label={t('Last hour')} value={fmt(a.last_hour)} />
                  <Stat label={t('24 h')} value={fmt(a.last_24h)} />
                  <Stat label={t('7 days')} value={fmt(a.last_7d)} />
                  <Stat label={t('30 days')} value={fmt(a.last_30d)} />
                </Grid>
              </Section>

              <Section title={t('Flights')}>
                <Grid>
                  <Stat label={t('Uploaded')} value={fmt(f.total)} />
                  <Stat label={t('Last 24 h')} value={fmt(f.last_24h)} />
                  <Stat label={t('7 days')} value={fmt(f.last_7d)} />
                  <Stat label={t('Pilots flying')} value={fmt(u.with_flight)} />
                  <Stat label={t('Scored')} value={fmt(f.scored)} />
                  <Stat label={t('Held')} value={fmt(f.held)} />
                  <Stat label={t('Rejected')} value={fmt(f.rejected)} />
                  <Stat label={t('Duplicates')} value={fmt(f.duplicate)} />
                  <Stat label={t('Errors')} value={fmt(f.error)} />
                  <Stat label={t('Hours')} value={fmt(f.airborne_hours)} />
                  <Stat label={t('Km')} value={fmt(f.airborne_km)} />
                </Grid>
              </Section>

              <Section title={t('Flights per day (Z)')}>
                <Card><Bars days={data.daily} pick="flights" unit="flights" /></Card>
              </Section>

              <Section title={t('ADS-B')}>
                <Grid>
                  <Stat label={t('Verified')} value={fmt(v.verified)} />
                  <Stat label={t('No data')} value={fmt(v.no_data)} />
                  <Stat label={t('Mismatch')} value={fmt(v.rejected)} />
                  <Stat label={t('Error')} value={fmt(v.error)} />
                  <Stat label={t('Not checked')} value={fmt(v.unchecked)} />
                </Grid>
              </Section>

              <Section title={t('Social')}>
                <Grid>
                  <Stat label={t('Posts')} value={fmt(s.posts)} />
                  <Stat label={t('Posts 7 d')} value={fmt(s.posts_last_7d)} />
                  <Stat label={t('Likes')} value={fmt(s.likes)} />
                  <Stat label={t('Comments')} value={fmt(s.comments)} />
                  <Stat label={t('Follows')} value={fmt(s.follows)} />
                  <Stat label={t('Messages')} value={fmt(s.messages)} />
                  <Stat label={t('Messages 7 d')} value={fmt(s.messages_last_7d)} />
                  <Stat label={t('Clubs')} value={fmt(s.clubs)} />
                  <Stat label={t('Ranked')} value={fmt(u.ranked_opt_in)} />
                  <Stat label={t('Findable')} value={fmt(u.findable)} />
                  <Stat label={t('Public')} value={fmt(u.public_account)} />
                </Grid>
              </Section>

              <Section title={t('Worker')}>
                <Grid>
                  <Stat label={t('In queue')} value={fmt(j.pending)} />
                  <Stat label={t('Failed 7 d')} value={fmt(j.failed)} />
                  <Stat label={t('Flights waiting')} value={fmt(f.in_queue)} />
                </Grid>
              </Section>

              <View style={{ marginTop: space.lg, marginHorizontal: space.lg }}>
                <ErrorText>{error}</ErrorText>
                <Button testID="admin-refresh" title={busy ? t('Refreshing…') : t('Refresh')} kind="plain" icon="refresh" onPress={load} disabled={busy} />
                <P muted center>{new Date(data.generated_at).toISOString().slice(0, 16).replace('T', ' ')}Z</P>
              </View>
            </>
          )}
        </Column>
      </ScrollView>
    </Screen>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginHorizontal: space.lg, marginTop: space.lg }}>{children}</View>;
}

function Stat({ label, value, testID }: { label: string; value: string; testID?: string }) {
  return (
    <View style={{ flexGrow: 1, flexBasis: 96, padding: space.md, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, alignItems: 'center' }}>
      <Text numberOfLines={1} style={[type.small, { color: colors.muted, fontWeight: '700' }]}>{label}</Text>
      <Text testID={testID} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[type.number, { fontSize: 26, fontWeight: '900', color: colors.text, marginTop: 2 }]}>{value}</Text>
    </View>
  );
}

/** One bar per Zulu day for the last 30 days; tap one to read it. */
function Bars({ days, pick, unit }: { days: Day[]; pick: 'signups' | 'flights'; unit: string }) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const height = 110;
  const val = (d: Day) => Number(d[pick]);
  const max = Math.max(1, ...days.map(val));
  const slot = days.length ? width / days.length : 0;
  const bar = Math.max(2, slot - 2);
  const shown = picked === null ? days.length - 1 : picked;
  const d = days[shown];
  return (
    <View>
      <Text style={[type.body, { color: colors.text, fontWeight: '700', marginBottom: space.sm }]}>
        {d ? `${shortDay(d.day)}: ${fmt(val(d))} ${unit}` : ''}
        <Text style={{ color: colors.muted, fontWeight: '600' }}>{`  ·  peak ${fmt(max === 1 && !days.some((x) => val(x)) ? 0 : max)}`}</Text>
      </Text>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
        {width ? (
          <Svg width={width} height={height}>
            <Rect x={0} y={height - 1} width={width} height={1} fill={colors.line} />
            {days.map((x, i) => {
              const h = val(x) > 0 ? Math.max(3, (val(x) / max) * (height - 8)) : 0;
              return h ? <Rect key={x.day} x={i * slot + 1} y={height - 1 - h} width={bar} height={h} rx={Math.min(4, bar / 2)} fill={colors.accent} opacity={i === shown ? 1 : 0.5} /> : null;
            })}
          </Svg>
        ) : null}
        <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, flexDirection: 'row' }}>
          {days.map((x, i) => (
            <Pressable key={x.day} accessibilityRole="button" accessibilityLabel={`${shortDay(x.day)}: ${fmt(val(x))} ${unit}`} onPress={() => setPicked(i)} style={{ flex: 1 }} />
          ))}
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        <Text style={[type.small, { color: colors.muted }]}>{days[0] ? shortDay(days[0].day) : ''}</Text>
        <Text style={[type.small, { color: colors.muted }]}>{days.length ? shortDay(days[days.length - 1]!.day) : ''}</Text>
      </View>
    </View>
  );
}
