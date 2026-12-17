/**
 * Design your emblem: shape, colour, symbol and finish. Shown on boards, the
 * ranked map and your share cards. Shop extras you own appear alongside the
 * free ones; the rest show a lock and a link to the shop.
 */
import { AircraftAvatar, AIRCRAFT_NAMES, type AircraftKind } from '../components/Aircraft';
import { EMBLEM_COLORS, EMBLEM_GLYPHS, EMBLEM_SHAPES, emblemOrDefault, SHOP_ITEMS, type Emblem as EmblemT, type EmblemFinish, type ShopKind } from '@airspace/core';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Emblem from '../components/Emblem';
import { Button, Card, Column, ErrorText, H, Loading, Screen } from '../components/ui';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { shopOpenForTesting } from '../lib/shopTesting';
import { colors, space, type } from '../theme';
import { N_, t, tMaybe } from '../lib/i18n';

const GLYPH_LABEL: Record<string, string> = { ...AIRCRAFT_NAMES, initials: N_('Initials') };
const SHAPE_LABEL: Record<string, string> = { hex: N_('Hex'), circle: N_('Round'), shield: N_('Shield'), diamond: N_('Diamond') };
for (const i of SHOP_ITEMS) if (i.kind === 'shape') SHAPE_LABEL[i.value] = i.label;
const shopValues = (kind: ShopKind) => SHOP_ITEMS.filter((i) => i.kind === kind);

export default function EmblemEditor() {
  const { session } = useSession();
  const [name, setName] = useState('');
  const [e, setE] = useState<EmblemT | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // null until we know what you own, so nothing flashes as locked.
  const [owned, setOwned] = useState<Set<string> | null>(null);

  useEffect(() => {
    supabase.from('profiles').select('display_name, emblem').single().then(({ data }) => {
      setName(data?.display_name ?? '');
      setE(emblemOrDefault(data?.emblem, session?.user.id ?? 'me'));
    });
    // While we test, every shop item is free to wear.
    shopOpenForTesting().then((open) => open
      ? setOwned(new Set(SHOP_ITEMS.map((i) => i.id)))
      : supabase.from('pilot_items').select('item').then(({ data }) => setOwned(new Set((data ?? []).map((r) => r.item as string)))));
  }, [session]);

  const save = async () => {
    if (!e) return;
    setSaving(true); setError('');
    const { error: err } = await supabase.from('profiles').update({ emblem: e }).eq('id', session!.user.id);
    setSaving(false);
    if (err) setError(err.message); else (router.canGoBack() ? router.back() : router.replace('/profile'));
  };

  if (!e) return <Screen><Loading /></Screen>;
  const pick = (k: keyof EmblemT, v: string) => setE({ ...e, [k]: v } as EmblemT);
  const has = (kind: ShopKind, value: string) => !!owned?.has(SHOP_ITEMS.find((i) => i.kind === kind && i.value === value)!.id);
  const shapes = [...EMBLEM_SHAPES, ...shopValues('shape').filter((i) => has('shape', i.value)).map((i) => i.value)] as EmblemT['shape'][];
  const glyphs = [...EMBLEM_GLYPHS, ...shopValues('glyph').filter((i) => has('glyph', i.value)).map((i) => i.value)] as EmblemT['glyph'][];
  const colorsList = [...EMBLEM_COLORS, ...shopValues('color').filter((i) => has('color', i.value)).map((i) => i.value)];
  const finishes = ['flat', ...shopValues('finish').filter((i) => has('finish', i.value)).map((i) => i.value)] as EmblemFinish[];
  const lockedAircraft = owned ? shopValues('glyph').filter((i) => !has('glyph', i.value)) : [];
  const lockedCount = owned ? SHOP_ITEMS.filter((i) => !owned.has(i.id)).length : 0;
  const option = (on: boolean) => ({
    alignItems: 'center' as const, padding: 8, borderRadius: 14, borderWidth: 2,
    borderColor: on ? colors.accent : 'transparent', backgroundColor: on ? colors.accentSoft : 'transparent',
  });

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <Column>
          <View style={{ alignItems: 'center', paddingTop: 28, paddingBottom: 8, paddingHorizontal: space.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 28 }}>
              <Emblem emblem={e} name={name} size={128} ring={colors.card} testID="emblem-preview" />
              {/* The aircraft you fly across the map: animated, in your colour. */}
              <AircraftAvatar testID="avatar-preview" kind={e.glyph === 'initials' ? 'plane' : (e.glyph as AircraftKind)} color={e.color} size={128} heading={20} />
            </View>
            <Text style={[type.title, { color: colors.text, marginTop: 12 }]}>{name}</Text>
          </View>
          <Card>
            <H>{t('Shape')}</H>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {shapes.map((s) => (
                <Pressable key={s} accessibilityRole="button" accessibilityLabel={t('{name} shape', { name: tMaybe(SHAPE_LABEL[s]) })} accessibilityState={{ selected: e.shape === s }} onPress={() => pick('shape', s)} style={option(e.shape === s)}>
                  <Emblem emblem={{ ...e, shape: s }} name={name} size={52} ring={colors.card} />
                  <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', marginTop: 2 }}>{tMaybe(SHAPE_LABEL[s])}</Text>
                </Pressable>
              ))}
            </View>
          </Card>
          <Card>
            <H>{t('Colour')}</H>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {colorsList.map((c, i) => (
                <Pressable key={c} accessibilityRole="button" accessibilityLabel={`Colour ${i + 1}`} accessibilityState={{ selected: e.color === c }} onPress={() => pick('color', c)}
                  style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c, borderWidth: e.color === c ? 4 : 1.5, borderColor: e.color === c ? colors.text : colors.line }} />
              ))}
            </View>
          </Card>
          <Card>
            <H>{t('Aircraft')}</H>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {glyphs.map((g) => (
                <Pressable key={g} accessibilityRole="button" accessibilityLabel={t('{name} symbol', { name: tMaybe(GLYPH_LABEL[g]) })} accessibilityState={{ selected: e.glyph === g }} onPress={() => pick('glyph', g)} style={[option(e.glyph === g), { width: 92 }]}>
                  {g === 'initials'
                    ? <Emblem emblem={{ ...e, glyph: g }} name={name} size={60} ring={colors.card} />
                    : <AircraftAvatar kind={g as AircraftKind} color={e.color} size={60} animate={e.glyph === g} />}
                  <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', marginTop: 2, textAlign: 'center' }}>{tMaybe(GLYPH_LABEL[g])}</Text>
                </Pressable>
              ))}
            </View>
            {lockedAircraft.length ? (
              <>
                {/* The rest of the hangar: a look at each, bought with coins in the shop. */}
                <Text style={[type.small, { color: colors.muted, fontWeight: '700', marginTop: 14, marginBottom: 6 }]}>{t('In the shop')}</Text>
                <View testID="locked-aircraft" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {lockedAircraft.map((i) => (
                    <Pressable key={i.id} testID={`locked-${i.value}`} accessibilityRole="button" accessibilityLabel={t('{name}, {price} coins in the shop', { name: tMaybe(i.label), price: i.price })} onPress={() => router.navigate('/shop')} style={[option(false), { width: 92, opacity: 0.6 }]}>
                      <AircraftAvatar kind={i.value as AircraftKind} color={e.color} size={52} animate={false} />
                      <Text style={{ color: colors.text, fontSize: 11, fontWeight: '700', marginTop: 2, textAlign: 'center' }}>{tMaybe(GLYPH_LABEL[i.value])}</Text>
                      <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '600' }}>{i.price} coins</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}
          </Card>
          <Card>
            <H>{t('Finish')}</H>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {finishes.map((f) => (
                <Pressable key={f} testID={`finish-${f}`} accessibilityRole="button" accessibilityLabel={t('{name} finish', { name: f === 'flat' ? t('Flat') : tMaybe(SHOP_ITEMS.find((i) => i.value === f)!.label) })} accessibilityState={{ selected: (e.finish ?? 'flat') === f }} onPress={() => pick('finish', f)} style={option((e.finish ?? 'flat') === f)}>
                  <Emblem emblem={{ ...e, finish: f }} name={name} size={52} ring={colors.card} />
                  <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', marginTop: 2 }}>{f === 'flat' ? t('Flat') : tMaybe(SHOP_ITEMS.find((i) => i.value === f)!.label).replace(' 3D', '')}</Text>
                </Pressable>
              ))}
            </View>
            {lockedCount ? (
              <Pressable testID="emblem-to-shop" accessibilityRole="button" accessibilityLabel={t('Open the shop')} onPress={() => router.navigate('/shop')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 }}>
                <Text style={{ color: colors.accent, fontWeight: '700' }}>{t('Aircraft, 3D finishes and more colours in the shop')}</Text>
              </Pressable>
            ) : null}
          </Card>
          <View style={{ marginHorizontal: 20, marginTop: 8 }}>
            <ErrorText>{error}</ErrorText>
            <Button testID="emblem-save" title={saving ? t('Saving…') : t('Save emblem')} icon="checkmark-circle" onPress={save} disabled={saving} />
            <Button title={t('Cancel')} kind="plain" onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} />
          </View>
        </Column>
      </ScrollView>
    </Screen>
  );
}
