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

type Counts = Record<string, number>;
interface Day { day: string; signups: number; flights: number }
interface Stats {
  generated_at: string;
  users: Counts; active: Counts; flights: Counts; adsb: Counts; social: Counts; jobs: Counts;
  daily: Day[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDay = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const fmt = (n: number | undefined) => compactNumber(Number(n ?? 0));

export default function AdminScreen() {
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    const { data: d, error: e } = await supabase.rpc('admin_stats');
    setBusy(false);
    if (e) { setError(/Only admins/.test(e.message) ? 'Not available.' : e.message); return; }
    setError(''); setData(d as Stats);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const back = () => (router.canGoBack() ? router.back() : router.replace('/profile'));
  const u = data?.users ?? {}, a = data?.active ?? {}, f = data?.flights ?? {}, v = data?.adsb ?? {}, s = data?.social ?? {}, j = data?.jobs ?? {};

  return (
    <Screen>
      <TopBar title="Stats" onBack={back} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }} refreshControl={<RefreshControl refreshing={busy && !!data} onRefresh={load} />}>
        <Column>
          {!data ? (
            error ? <Card><ErrorText>{error}</ErrorText><Button title="Back" kind="plain" onPress={back} /></Card> : <Loading />
          ) : (
            <>
              <Section title="Accounts">
                <Grid>
                  <Stat testID="admin-users" label="Total" value={fmt(u.total)} />
                  <Stat label="Last 24 h" value={fmt(u.last_24h)} />
                  <Stat label="Today (Z)" value={fmt(u.today)} />
                  <Stat label="7 days" value={fmt(u.last_7d)} />
                  <Stat label="30 days" value={fmt(u.last_30d)} />
                  <Stat label="Set up" value={fmt(u.onboarded)} />
                </Grid>
              </Section>

              <Section title="Sign-ups per day (Z)">
                <Card><Bars days={data.daily} pick="signups" unit="sign-ups" /></Card>
              </Section>

              <Section title="Active pilots">
                <Grid>
                  <Stat label="Last hour" value={fmt(a.last_hour)} />
                  <Stat label="24 h" value={fmt(a.last_24h)} />
                  <Stat label="7 days" value={fmt(a.last_7d)} />
                  <Stat label="30 days" value={fmt(a.last_30d)} />
                </Grid>
              </Section>

              <Section title="Flights">
                <Grid>
                  <Stat label="Uploaded" value={fmt(f.total)} />
                  <Stat label="Last 24 h" value={fmt(f.last_24h)} />
                  <Stat label="7 days" value={fmt(f.last_7d)} />
                  <Stat label="Pilots flying" value={fmt(u.with_flight)} />
                  <Stat label="Scored" value={fmt(f.scored)} />
                  <Stat label="Held" value={fmt(f.held)} />
                  <Stat label="Rejected" value={fmt(f.rejected)} />
                  <Stat label="Duplicates" value={fmt(f.duplicate)} />
                  <Stat label="Errors" value={fmt(f.error)} />
                  <Stat label="Hours" value={fmt(f.airborne_hours)} />
                  <Stat label="Km" value={fmt(f.airborne_km)} />
                </Grid>
              </Section>

              <Section title="Flights per day (Z)">
                <Card><Bars days={data.daily} pick="flights" unit="flights" /></Card>
              </Section>

              <Section title="ADS-B">
                <Grid>
                  <Stat label="Verified" value={fmt(v.verified)} />
                  <Stat label="No data" value={fmt(v.no_data)} />
                  <Stat label="Mismatch" value={fmt(v.rejected)} />
                  <Stat label="Error" value={fmt(v.error)} />
                  <Stat label="Not checked" value={fmt(v.unchecked)} />
                </Grid>
              </Section>

              <Section title="Social">
                <Grid>
                  <Stat label="Posts" value={fmt(s.posts)} />
                  <Stat label="Posts 7 d" value={fmt(s.posts_last_7d)} />
                  <Stat label="Likes" value={fmt(s.likes)} />
                  <Stat label="Comments" value={fmt(s.comments)} />
                  <Stat label="Follows" value={fmt(s.follows)} />
                  <Stat label="Messages" value={fmt(s.messages)} />
                  <Stat label="Messages 7 d" value={fmt(s.messages_last_7d)} />
                  <Stat label="Clubs" value={fmt(s.clubs)} />
                  <Stat label="Ranked" value={fmt(u.ranked_opt_in)} />
                  <Stat label="Findable" value={fmt(u.findable)} />
                  <Stat label="Public" value={fmt(u.public_account)} />
                </Grid>
              </Section>

              <Section title="Worker">
                <Grid>
                  <Stat label="In queue" value={fmt(j.pending)} />
                  <Stat label="Failed 7 d" value={fmt(j.failed)} />
                  <Stat label="Flights waiting" value={fmt(f.in_queue)} />
                </Grid>
              </Section>

              <View style={{ marginTop: space.lg, marginHorizontal: space.lg }}>
                <ErrorText>{error}</ErrorText>
                <Button testID="admin-refresh" title={busy ? 'Refreshing…' : 'Refresh'} kind="plain" icon="refresh" onPress={load} disabled={busy} />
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
