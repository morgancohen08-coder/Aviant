/**
 * Challenges tab: this week's three challenges (earn coins), the daily shop
 * (spend them on emblem extras) and the gift box (a little something for
 * opening the app on consecutive days). Coins are cosmetic only: they never
 * touch points or standings. The server decides every balance and unlock.
 */
import { GIFT_TIERS, REROLL_COST, type Emblem as EmblemT, type ShopKind } from '@airspace/core';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, ScrollView, Text, View } from 'react-native';
import Coin, { Coins } from '../../components/Coin';
import Emblem from '../../components/Emblem';
import { Button, Card, Column, ErrorText, H, Icon, P, Screen, Section, Segmented } from '../../components/ui';
import { SPRING, useStill } from '../../lib/motion';
import { useMyPilot } from '../../lib/pilot';
import { refreshGift } from '../../lib/gift';
import { supabase } from '../../lib/supabase';
import { colors, radius, space, type } from '../../theme';

type View_ = 'challenges' | 'shop' | 'gift';
interface Challenge { slot: number; template: string; title: string; metric: string; target: number; coins: number; progress: number; claimed: boolean; week: string; rerolls_used: number; reroll_cost: number; balance: number }
interface ShopRow { id: string; kind: ShopKind; value: string; label: string; price: number; owned: boolean; day: string; balance: number }
interface Gift { claimed_today: boolean; tier: number; missed_one: boolean; coins: number[]; balance: number }

export default function Challenges() {
  const params = useLocalSearchParams<{ view?: View_ }>();
  const [view, setView] = useState<View_>(params.view ?? 'challenges');
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => { if (params.view) setView(params.view); }, [params.view]);
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: space.lg, marginTop: space.lg }}>
            <Text style={[type.small, { color: colors.muted, flex: 1 }]}>Coins buy emblem extras. They never change points or standings.</Text>
            <View testID="coin-balance" style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, marginLeft: space.md }}>
              <Coins amount={balance ?? 0} testID="coin-amount" />
            </View>
          </View>
          <View style={{ marginHorizontal: space.lg }}>
            <Segmented testID="challenge-view" value={view} onChange={setView} options={[
              { value: 'challenges', label: 'Weekly', icon: 'trophy' },
              { value: 'shop', label: 'Shop', icon: 'bag-handle' },
              { value: 'gift', label: 'Gift box', icon: 'gift' },
            ]} />
          </View>
          {view === 'challenges' ? <Weekly onBalance={setBalance} /> : view === 'shop' ? <Shop onBalance={setBalance} /> : <GiftBox onBalance={setBalance} />}
        </Column>
      </ScrollView>
    </Screen>
  );
}

function Weekly({ onBalance }: { onBalance: (n: number) => void }) {
  const [rows, setRows] = useState<Challenge[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('my_challenges');
    if (e) { setError(e.message); return; }
    const r = data as Challenge[];
    setRows(r);
    if (r[0]) onBalance(r[0].balance);
  }, [onBalance]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const act = async (fn: 'claim_challenge' | 'reroll_challenge', slot: number) => {
    setError('');
    const { error: e } = await supabase.rpc(fn, { p_slot: slot });
    if (e) setError(e.message);
    await load();
  };
  const cost = rows?.[0]?.reroll_cost ?? 0;
  return (
    <Section title="This week">
      <View>
        {(rows ?? []).map((c) => {
          const done = c.progress >= c.target;
          return (
            <Card key={c.slot} testID="challenge">
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
                <View style={{ width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.claimed ? colors.ok : done ? colors.accent : colors.accentSoft }}>
                  <Icon name={c.claimed ? 'checkmark' : METRIC_ICON[c.metric] ?? 'trophy'} size={24} color={c.claimed || done ? '#FFFFFF' : colors.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[type.h, { color: colors.text }]}>{c.title}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 4 }}>
                    <Coins amount={c.coins} size={14} />
                    <Text style={[type.small, { color: colors.muted }]}>· {fmtProgress(c)}</Text>
                  </View>
                </View>
              </View>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.line, marginTop: space.md }}>
                <View style={{ height: 8, borderRadius: 4, width: `${Math.round((c.progress / c.target) * 100)}%`, backgroundColor: c.claimed ? colors.ok : colors.accent }} />
              </View>
              {c.claimed ? <Text style={{ color: colors.ok, fontWeight: '700', marginTop: space.md }}>Collected</Text> : (
                <View style={{ flexDirection: 'row', gap: space.md }}>
                  {done ? <View style={{ flex: 1 }}><Button testID={`collect-${c.slot}`} title={`Collect ${c.coins}`} icon="sparkles" onPress={() => act('claim_challenge', c.slot)} /></View> : null}
                  <View style={{ flex: 1 }}>
                    <Button testID={`swap-${c.slot}`} kind="plain" icon="shuffle" title={cost === 0 ? 'Swap (free)' : `Swap (${cost} coins)`}
                      disabled={cost > (c.balance ?? 0)} onPress={() => act('reroll_challenge', c.slot)} />
                  </View>
                </View>
              )}
            </Card>
          );
        })}
        <ErrorText>{error}</ErrorText>
        <Card>
          <P muted>Three new challenges every Monday 00:00Z; progress starts over each week. Your first swap each week is free, then {REROLL_COST} coins. Only scored flights count, and nothing here asks you to fly faster, higher or longer in a day.</P>
        </Card>
      </View>
    </Section>
  );
}

const METRIC_ICON: Record<string, 'grid' | 'ribbon' | 'airplane' | 'calendar' | 'map' | 'people' | 'navigate'> = {
  new_hexes: 'grid', new_airports: 'ribbon', airports: 'ribbon', flights: 'airplane', days: 'calendar', regions: 'map', crew: 'people', distance_nm: 'navigate',
};
const fmtProgress = (c: Challenge) => `${Math.floor(c.progress)} of ${c.target}${c.metric === 'distance_nm' ? ' NM' : ''}`;

function Shop({ onBalance }: { onBalance: (n: number) => void }) {
  const [items, setItems] = useState<ShopRow[] | null>(null);
  const [error, setError] = useState('');
  const [just, setJust] = useState('');
  const pilot = useMyPilot();
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('shop_today');
    if (e) { setError(e.message); return; }
    const r = data as ShopRow[];
    setItems(r);
    if (r[0]) onBalance(r[0].balance);
  }, [onBalance]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const buy = async (i: ShopRow) => {
    setError(''); setJust('');
    const { error: e } = await supabase.rpc('buy_item', { p_item: i.id });
    if (e) setError(e.message); else setJust(i.label);
    await load();
  };
  const preview = (i: ShopRow): EmblemT | null => {
    if (!pilot) return null;
    const base = { ...pilot.emblem };
    return i.kind === 'glyph' ? { ...base, glyph: i.value as EmblemT['glyph'], finish: base.finish ?? 'glossy' }
      : i.kind === 'shape' ? { ...base, shape: i.value as EmblemT['shape'] }
      : i.kind === 'finish' ? { ...base, finish: i.value as EmblemT['finish'] }
      : { ...base, color: i.value };
  };
  const balance = items?.[0]?.balance ?? 0;
  return (
    <Section title="Today's shop" right={<Text style={[type.small, { color: colors.muted }]}>New items daily at 00:00Z</Text>}>
      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          {(items ?? []).map((i) => {
            const e = preview(i);
            return (
              <View key={i.id} testID="shop-item" style={{ width: '46%', flexGrow: 1, minWidth: 140, padding: space.md, borderRadius: 18, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, alignItems: 'center' }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.muted, letterSpacing: 0.6, textTransform: 'uppercase' }}>{KIND_LABEL[i.kind]}</Text>
                <View style={{ height: 96, justifyContent: 'center' }}>{e && pilot ? <Emblem emblem={e} name={pilot.name} size={84} ring={colors.card} /> : null}</View>
                <Text style={{ fontWeight: '800', color: colors.text, textAlign: 'center' }}>{i.label}</Text>
                {i.owned ? <Text testID="shop-owned" style={{ color: colors.ok, fontWeight: '700', marginTop: space.sm }}>Owned</Text> : (
                  <View style={{ alignSelf: 'stretch' }}>
                    <Button testID={`buy-${i.id}`} title={`${i.price}`} icon="bag-add" kind={i.price <= balance ? 'primary' : 'plain'} disabled={i.price > balance} onPress={() => buy(i)} />
                  </View>
                )}
              </View>
            );
          })}
        </View>
        {just ? <Text testID="shop-bought" style={{ color: colors.ok, fontWeight: '700', marginTop: space.md }}>{just} is yours. Put it on in your emblem.</Text> : null}
        <ErrorText>{error}</ErrorText>
        {just ? <Button testID="shop-wear" title="Put it on" icon="brush" kind="plain" onPress={() => router.push('/emblem')} /> : null}
      </Card>
      <Card testID="coin-packs">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><Coin size={22} /><H>Coin packs</H></View>
        <P muted>Coming with the App Store and Google Play release, through their in-app purchase. Bought coins will only ever buy looks, never points or standings. For now, earn coins with challenges and the gift box.</P>
      </Card>
    </Section>
  );
}
const KIND_LABEL: Record<ShopKind, string> = { glyph: 'Aircraft', shape: 'Badge shape', finish: '3D finish', color: 'Colour' };

function GiftBox({ onBalance }: { onBalance: (n: number) => void }) {
  const [gift, setGift] = useState<Gift | null>(null);
  const [error, setError] = useState('');
  const [opened, setOpened] = useState<number | null>(null);
  const still = useStill();
  const pop = useRef(new Animated.Value(1)).current;
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('gift_box');
    if (e) { setError(e.message); return; }
    setGift(data as Gift);
    onBalance((data as Gift).balance);
  }, [onBalance]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const open = async () => {
    setError('');
    const { data, error: e } = await supabase.rpc('claim_gift');
    if (e) { setError(e.message); return; }
    const g = data as Gift;
    setGift(g); onBalance(g.balance); setOpened(GIFT_TIERS[g.tier - 1]!);
    refreshGift();
    if (!still) { pop.setValue(0.6); Animated.spring(pop, { ...SPRING, toValue: 1 }).start(); }
  };
  if (!gift) return <Section title="Gift box"><Card><ErrorText>{error}</ErrorText></Card></Section>;
  return (
    <Section title="Gift box">
      <Card testID="gift-box">
        <P muted>Open the app on days in a row to walk the track; day 7 is the big one, then it starts again. Miss one day and you keep your place. No notifications, and nothing here is about flying.</P>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md, justifyContent: 'center' }}>
          {GIFT_TIERS.map((coins, i) => {
            const day = i + 1;
            const done = day < gift.tier || (day === gift.tier && gift.claimed_today);
            const today = day === gift.tier && !gift.claimed_today;
            const big = day === 7;
            return (
              <Animated.View key={day} testID={done ? 'gift-day-done' : 'gift-day'} style={{
                width: big ? '100%' : '30%', minWidth: 80, flexGrow: big ? 0 : 1, paddingVertical: space.md, borderRadius: 16, alignItems: 'center', gap: 4,
                backgroundColor: done ? colors.accentSoft : today ? colors.accent : colors.raised,
                borderWidth: 1.5, borderColor: done || today ? colors.accent : colors.line,
                transform: [{ scale: day === gift.tier && gift.claimed_today ? pop : 1 }],
              }}>
                <Text style={{ fontSize: 12, fontWeight: '800', color: today ? colors.accentText : colors.muted }}>DAY {day}</Text>
                <Icon name={done ? 'checkmark-circle' : big ? 'gift' : 'gift-outline'} size={big ? 34 : 24} color={today ? colors.accentText : done ? colors.accent : colors.muted} />
                <Coins amount={coins} size={big ? 18 : 13} color={today ? colors.accentText : colors.text} />
              </Animated.View>
            );
          })}
        </View>
        {gift.missed_one && !gift.claimed_today ? <Text style={{ color: colors.muted, marginTop: space.md }}>You missed a day, so it was forgiven: you keep your place.</Text> : null}
        {gift.claimed_today
          ? <Text testID="gift-opened" style={{ color: colors.ok, fontWeight: '700', marginTop: space.md, textAlign: 'center' }}>{opened ? `+${opened} coins. ` : ''}Today's gift is open. Next one after 00:00Z.</Text>
          : <Button testID="open-gift" title={`Open day ${gift.tier}`} icon="gift" onPress={open} />}
        <ErrorText>{error}</ErrorText>
      </Card>
    </Section>
  );
}
