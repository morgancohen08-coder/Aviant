/**
 * Shop tab: today's six items (the same for everyone, new each Zulu day at
 * 00:00Z), bought with coins from challenges and daily rewards, and coin packs
 * for real money once App Store and Google Play purchases exist. Everything
 * here is a look: nothing bought ever changes points or standings.
 */
import { type Emblem as EmblemT, type ShopKind } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import Coin, { Coins } from '../../components/Coin';
import { AircraftAvatar, type AircraftKind } from '../../components/Aircraft';
import Emblem from '../../components/Emblem';
import { Button, Card, Column, ErrorText, P, Screen, Section } from '../../components/ui';
import { useMyPilot } from '../../lib/pilot';
import { supabase } from '../../lib/supabase';
import { colors, radius, space, type } from '../../theme';

interface ShopRow { id: string; kind: ShopKind; value: string; label: string; price: number; owned: boolean; day: string; balance: number }

/** Coin packs as planned for the stores. Prices come from App Store / Google Play at release. */
const PACKS = [
  { coins: 250, name: 'Handful' },
  { coins: 700, name: 'Pocketful', bonus: 'Most popular' },
  { coins: 1600, name: 'Hangar full', bonus: 'Best value' },
];

export default function ShopTab() {
  const [balance, setBalance] = useState<number | null>(null);
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: space.lg, marginTop: space.lg }}>
            <Text style={[type.small, { color: colors.muted, flex: 1 }]}>Looks for your emblem. Nothing here changes points or standings.</Text>
            <View testID="coin-balance" style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, marginLeft: space.md }}>
              <Coins amount={balance ?? 0} testID="coin-amount" />
            </View>
          </View>
          <Shop onBalance={setBalance} />
          <Section title="Get coins">
            <Card testID="coin-packs">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                {PACKS.map((p) => (
                  <View key={p.coins} testID="coin-pack" style={{ flexGrow: 1, minWidth: 96, width: '30%', padding: space.md, borderRadius: 18, backgroundColor: colors.raised, borderWidth: 1, borderColor: p.bonus ? colors.accent : colors.line, alignItems: 'center', gap: 6 }}>
                    {p.bonus ? <Text style={{ fontSize: 10, fontWeight: '800', color: colors.accent, textTransform: 'uppercase', letterSpacing: 0.5 }}>{p.bonus}</Text> : <View style={{ height: 13 }} />}
                    <Coin size={30} />
                    <Text style={{ fontWeight: '900', fontSize: 18, color: colors.text }}>{p.coins}</Text>
                    <Text style={[type.small, { color: colors.muted }]}>{p.name}</Text>
                    <View style={{ alignSelf: 'stretch' }}><Button title="Soon" kind="plain" disabled onPress={() => {}} /></View>
                  </View>
                ))}
              </View>
              <View style={{ marginTop: space.md }}>
                <P muted>Coin packs arrive with the App Store and Google Play release, paid through their in-app purchase. Until then, earn coins in Challenges.</P>
              </View>
              <Button testID="shop-to-challenges" title="Earn coins in Challenges" icon="trophy-outline" kind="plain" onPress={() => router.navigate('/challenges')} />
            </Card>
          </Section>
        </Column>
      </ScrollView>
    </Screen>
  );
}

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
                <View style={{ height: 96, justifyContent: 'center' }}>
                  {/* Aircraft show as they'd fly on your map; other items on your badge. */}
                  {e && pilot ? (i.kind === 'glyph'
                    ? <AircraftAvatar testID="shop-aircraft" kind={i.value as AircraftKind} color={e.color} size={88} heading={20} />
                    : <Emblem emblem={e} name={pilot.name} size={84} ring={colors.card} />) : null}
                </View>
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
    </Section>
  );
}
const KIND_LABEL: Record<ShopKind, string> = { glyph: 'Aircraft', shape: 'Badge shape', finish: '3D finish', color: 'Colour' };
