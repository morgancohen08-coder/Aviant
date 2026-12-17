/**
 * Shop tab: today's six items (the same for everyone, new each Zulu day at
 * 00:00Z), bought with coins from challenges and daily rewards, and coin packs
 * for real money once App Store and Google Play purchases exist. Everything
 * here is a look: nothing bought ever changes points or standings.
 */
import { SHOP_ITEMS, type Emblem as EmblemT, type ShopKind } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import Coin, { Coins } from '../components/Coin';
import { AircraftAvatar, type AircraftKind } from '../components/Aircraft';
import Emblem from '../components/Emblem';
import { Button, Card, Column, ErrorText, H, P, Section } from '../components/ui';
import Sheet from '../components/Sheet';
import { useMyPilot } from '../lib/pilot';
import { supabase } from '../lib/supabase';
import { markShopNoticeSeen, shopNoticeSeen, shopOpenForTesting } from '../lib/shopTesting';
import { colors, radius, space, type } from '../theme';
import { N_, t, tMaybe } from '../lib/i18n';

interface ShopRow { id: string; kind: ShopKind; value: string; label: string; price: number; owned: boolean; day: string; balance: number }

/**
 * Coin packs as planned for the stores. Prices come from App Store / Google Play at release.
 * No "Most popular" or "Best value" badges: nothing has sold, so those would be made-up claims.
 */
const PACKS = [
  { coins: 250, name: N_('Handful') },
  { coins: 700, name: N_('Pocketful') },
  { coins: 1600, name: N_('Hangar full') },
];

export default function ShopTab() {
  const [balance, setBalance] = useState<number | null>(null);
  // null until the server answers; true while we test (coins off, everything free).
  const [testing, setTesting] = useState<boolean | null>(null);
  const [notice, setNotice] = useState(false);
  useFocusEffect(useCallback(() => {
    shopOpenForTesting().then((open) => { setTesting(open); if (open && !shopNoticeSeen()) setNotice(true); });
  }, []));
  const closeNotice = () => { markShopNoticeSeen(); setNotice(false); };
  return (
    <Sheet title={t('Shop')} testID="shop-sheet">
      <Modal visible={notice} transparent animationType="fade" onRequestClose={closeNotice}>
        <View style={{ flex: 1, backgroundColor: 'rgba(5,8,20,0.55)', justifyContent: 'center', alignItems: 'center', padding: space.lg }}>
          <View testID="shop-testing-notice" accessibilityRole="alert" style={{ width: '100%', maxWidth: 420, backgroundColor: colors.card, borderRadius: radius.card, padding: space.lg }}>
            <View style={{ alignItems: 'center', marginBottom: space.sm }}><Coin size={44} /></View>
            <H>{t('Coins are off while we test')}</H>
            <P>{t('Every item in the shop is free to wear for now. Pick yours in your emblem. Coins and items are wiped when the beta ends.')}</P>
            <Button testID="shop-testing-ok" title={t('OK')} onPress={closeNotice} />
          </View>
        </View>
      </Modal>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          {testing === null ? null : testing ? <FreeShop /> : <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginHorizontal: space.lg, marginTop: space.lg }}>
            <View testID="coin-balance" style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, marginLeft: space.md }}>
              <Coins amount={balance ?? 0} testID="coin-amount" />
            </View>
          </View>
          <Shop onBalance={setBalance} />
          <Section title={t('Get coins')}>
            <Card testID="coin-packs">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                {PACKS.map((p) => (
                  <View key={p.coins} testID="coin-pack" style={{ flexGrow: 1, minWidth: 96, width: '30%', padding: space.md, borderRadius: 18, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, alignItems: 'center', gap: 6 }}>
                    <Coin size={30} />
                    <Text style={{ fontWeight: '900', fontSize: 18, color: colors.text }}>{p.coins}</Text>
                    <Text style={[type.small, { color: colors.muted }]}>{t(p.name)}</Text>
                    <View style={{ alignSelf: 'stretch' }}><Button title={t('Soon')} kind="plain" disabled onPress={() => {}} /></View>
                  </View>
                ))}
              </View>
              <Button testID="shop-to-challenges" title={t('Earn coins in Challenges')} icon="trophy-outline" kind="plain" onPress={() => router.replace('/challenges')} />
            </Card>
          </Section>
          </>}
        </Column>
      </ScrollView>
    </Sheet>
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
    // Refresh first, so "is yours" appears together with the item marked Owned.
    await load();
    if (e) setError(e.message); else setJust(i.label);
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
    <Section title={t("Today's shop")} right={<Text style={[type.small, { color: colors.muted }]}>{t('New items daily at 00:00Z')}</Text>}>
      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          {(items ?? []).map((i) => {
            const e = preview(i);
            return (
              <View key={i.id} testID="shop-item" style={{ width: '46%', flexGrow: 1, minWidth: 140, padding: space.md, borderRadius: 18, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, alignItems: 'center' }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.muted, letterSpacing: 0.6, textTransform: 'uppercase' }}>{t(KIND_LABEL[i.kind])}</Text>
                <View style={{ height: 96, justifyContent: 'center' }}>
                  {/* Aircraft show as they'd fly on your map; other items on your badge. */}
                  {e && pilot ? (i.kind === 'glyph'
                    ? <AircraftAvatar testID="shop-aircraft" kind={i.value as AircraftKind} color={e.color} size={88} heading={20} />
                    : <Emblem emblem={e} name={pilot.name} size={84} ring={colors.card} />) : null}
                </View>
                <Text style={{ fontWeight: '800', color: colors.text, textAlign: 'center' }}>{tMaybe(i.label)}</Text>
                {i.owned ? <Text testID="shop-owned" style={{ color: colors.ok, fontWeight: '700', marginTop: space.sm }}>{t('Owned')}</Text> : (
                  <View style={{ alignSelf: 'stretch' }}>
                    <Button testID={`buy-${i.id}`} title={`${i.price}`} icon="bag-add" kind={i.price <= balance ? 'primary' : 'plain'} disabled={i.price > balance} onPress={() => buy(i)} />
                  </View>
                )}
              </View>
            );
          })}
        </View>
        {just ? <Text testID="shop-bought" style={{ color: colors.ok, fontWeight: '700', marginTop: space.md }}>{t('{name} is yours. Put it on in your emblem.', { name: tMaybe(just) })}</Text> : null}
        <ErrorText>{error}</ErrorText>
        {just ? <Button testID="shop-wear" title={t('Put it on')} icon="brush" kind="plain" onPress={() => router.push('/emblem')} /> : null}
      </Card>
    </Section>
  );
}
/** While we test: every item, free to wear, no coins. */
function FreeShop() {
  const pilot = useMyPilot();
  return (
    <Section title={t('All items')}>
      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          {SHOP_ITEMS.map((i) => {
            const e = pilot ? previewEmblem(pilot.emblem, i.kind, i.value) : null;
            return (
              <View key={i.id} testID="shop-item" style={{ width: '46%', flexGrow: 1, minWidth: 140, padding: space.md, borderRadius: 18, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, alignItems: 'center' }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.muted, letterSpacing: 0.6, textTransform: 'uppercase' }}>{t(KIND_LABEL[i.kind])}</Text>
                <View style={{ height: 96, justifyContent: 'center' }}>
                  {e && pilot ? (i.kind === 'glyph'
                    ? <AircraftAvatar kind={i.value as AircraftKind} color={e.color} size={88} heading={20} />
                    : <Emblem emblem={e} name={pilot.name} size={84} ring={colors.card} />) : null}
                </View>
                <Text style={{ fontWeight: '800', color: colors.text, textAlign: 'center' }}>{tMaybe(i.label)}</Text>
                <Text testID="shop-free" style={{ color: colors.ok, fontWeight: '700', marginTop: space.sm }}>{t('Free')}</Text>
              </View>
            );
          })}
        </View>
        <Button testID="shop-wear" title={t('Put one on')} icon="brush" kind="plain" onPress={() => router.push('/emblem')} />
      </Card>
    </Section>
  );
}
const previewEmblem = (base: EmblemT, kind: ShopKind, value: string): EmblemT =>
  kind === 'glyph' ? { ...base, glyph: value as EmblemT['glyph'], finish: base.finish ?? 'glossy' }
    : kind === 'shape' ? { ...base, shape: value as EmblemT['shape'] }
    : kind === 'finish' ? { ...base, finish: value as EmblemT['finish'] }
    : { ...base, color: value };
const KIND_LABEL: Record<ShopKind, string> = { glyph: N_('Aircraft'), shape: N_('Badge shape'), finish: N_('3D finish'), color: N_('Colour') };
