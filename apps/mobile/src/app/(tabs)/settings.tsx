/**
 * Settings: how the app looks (appearance and colour theme), your public details
 * and privacy, blocked pilots, and the account itself.
 */
import { crownTitle, emblemOrDefault, type TitleStyle } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { APP_NAME, PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL } from '../../brand';
import Emblem from '../../components/Emblem';
import { Button, Card, Column, ErrorText, Field, H, P, Screen, Segmented, Section } from '../../components/ui';
import { setBlocked, useBlocks } from '../../lib/blocks';
import { setReturnTab } from '../../lib/returnTab';
import { updateSettings, useSettings, type Appearance } from '../../lib/settings';
import { supabase } from '../../lib/supabase';
import { colors, radius, space, THEMES, triad, type, type ThemeId } from '../../theme';
import { glassMaterial } from '../../components/GlassTabBar';
import { useSolid } from '../../lib/motion';

const MATERIAL_NOTE = {
  'liquid-glass': "Tab bar: Apple's Liquid Glass.",
  blur: "Tab bar: frosted blur. Apple's Liquid Glass appears on iPhones with iOS 26 or later.",
  frosted: 'Tab bar: frosted surface.',
  solid: 'Tab bar: solid, because Reduce Transparency is on in your phone settings.',
} as const;

export default function Settings() {
  const settings = useSettings();
  const solid = useSolid();
  const [name, setName] = useState('');
  const [home, setHome] = useState('');
  const [optIn, setOptIn] = useState(false);
  const [findable, setFindable] = useState(false);
  const [style, setStyle] = useState<TitleStyle>('neutral');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reviewer, setReviewer] = useState(false);
  const blocks = useBlocks();

  // Reloaded each time the tab opens: the opt-in can also be turned on from the map.
  useFocusEffect(useCallback(() => {
    supabase.from('profiles').select('display_name, home_airport, competitive_opt_in, title_style, discoverable').single().then(({ data }) => {
      if (!data) return;
      setName(data.display_name); setHome(data.home_airport ?? ''); setOptIn(data.competitive_opt_in); setStyle(data.title_style); setFindable(data.discoverable);
    });
    blocks.reload();
    supabase.rpc('is_reviewer').then(({ data }) => setReviewer(data === true));
  }, [blocks.reload]));

  const save = async () => {
    setError(''); setSaved(false);
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles')
      .update({ display_name: name.trim(), home_airport: home.trim().toUpperCase() || null, competitive_opt_in: optIn, title_style: style, discoverable: findable })
      .eq('id', u.user!.id);
    if (e) setError(e.message); else setSaved(true);
  };
  const deleteAccount = async () => {
    const { error: e } = await supabase.rpc('delete_my_account');
    if (e) setError(e.message); else await supabase.auth.signOut();
  };
  // Changing the look re-renders the whole app; come back here afterwards.
  const look = (patch: Parameters<typeof updateSettings>[0]) => { setReturnTab('settings'); updateSettings(patch); };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
        <Column>
          <Section title="Look">
            <Card>
              <H>Appearance</H>
              <Segmented value={settings.appearance} onChange={(v: Appearance) => look({ appearance: v })} options={[
                { value: 'system', label: 'Auto', icon: 'phone-portrait-outline' },
                { value: 'light', label: 'Light', icon: 'sunny-outline' },
                { value: 'dark', label: 'Dark', icon: 'moon-outline' },
              ]} />
              <View style={{ height: space.lg }} />
              <H>Colour theme</H>
              <P muted>Each theme uses three colours spaced evenly around the colour wheel: yours, other pilots', and what's new.</P>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md }}>
                {(Object.keys(THEMES) as ThemeId[]).map((id) => {
                  const on = settings.theme === id;
                  return (
                    <Pressable key={id} testID={`theme-${id}`} accessibilityRole="button" accessibilityLabel={`${THEMES[id].name} theme`} accessibilityState={{ selected: on }}
                      onPress={() => look({ theme: id })}
                      style={{ flexGrow: 1, minWidth: 130, padding: space.md, borderRadius: radius.button, borderWidth: 2, borderColor: on ? colors.accent : colors.line, backgroundColor: on ? colors.accentSoft : colors.card, gap: space.sm }}>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {triad(id).map((c) => <View key={c} style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c }} />)}
                      </View>
                      <Text style={{ fontWeight: '800', color: colors.text }}>{THEMES[id].name}{id === 'sky' ? ' (default)' : ''}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.lg }}>
                <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>Reduce motion (no sliding, springs or reveal animations)</Text>
                <Switch accessibilityLabel="Reduce motion" value={settings.reduceMotion} onValueChange={(v) => updateSettings({ reduceMotion: v })} />
              </View>
              <Text testID="glass-material" style={[type.small, { color: colors.muted, marginTop: space.md }]}>{MATERIAL_NOTE[glassMaterial(solid)]}</Text>
            </Card>
          </Section>

          <Section title="Your pilot profile">
            <Card>
              <Field label="Display name (shown on boards)" value={name} onChangeText={setName} />
              <Field label="Home airport (e.g. CYBW)" value={home} onChangeText={setHome} autoCapitalize="characters" />
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: space.sm }}>
                <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>Show me on the competitive map and boards</Text>
                <Switch accessibilityLabel="Show me on the competitive map and boards" value={optIn} onValueChange={setOptIn} />
              </View>
              <P muted>Off by default. Your tracks and registrations are never shown to anyone.</P>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: space.sm }}>
                <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>Let other pilots find my profile</Text>
                <Switch accessibilityLabel="Let other pilots find my profile" value={findable} onValueChange={setFindable} />
              </View>
              <P muted>Off by default. Others then see your name, emblem, title and totals and can follow you. Never your flights, times, places, home airport or registrations.</P>
              <Text style={{ fontSize: 13, color: colors.muted, marginTop: space.lg }}>How your titles read</Text>
              <Segmented value={style} onChange={setStyle} options={(['king', 'queen', 'neutral'] as const).map((v) => ({ value: v, label: [1, 2, 3].map((p) => crownTitle(p, v)).join(' / ') }))} />
              <ErrorText>{error}</ErrorText>
              {saved ? <P muted>Saved.</P> : null}
              <Button testID="save-profile" title="Save" onPress={save} />
            </Card>
          </Section>

          {blocks.list.length || reviewer ? (
            <Section title="Safety">
              {blocks.list.length ? (
                <Card testID="blocked-pilots">
                  <H>Blocked pilots</H>
                  <P muted>Hidden from your boards and crowns. They aren't told.</P>
                  {blocks.list.map((b) => (
                    <View key={b.seed} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
                      <Emblem emblem={emblemOrDefault(b.emblem, b.seed)} name={b.display_name} size={34} ring={colors.card} />
                      <Text style={{ flex: 1, color: colors.text, fontSize: 15 }}>{b.display_name}</Text>
                      <View style={{ width: 120 }}><Button title="Unblock" kind="plain" onPress={async () => { await setBlocked(b.seed, false); blocks.reload(); }} /></View>
                    </View>
                  ))}
                </Card>
              ) : null}
              {reviewer ? (
                <Card>
                  <H>Reviewer</H>
                  <Button testID="open-review" title="Review held flights" kind="plain" icon="shield-checkmark-outline" onPress={() => router.push('/review')} />
                </Card>
              ) : null}
            </Section>
          ) : null}

          <Section title={`About ${APP_NAME}`}>
            <Card>
              <P muted>A game only: not for navigation and not an official logbook. Nothing to do in the cockpit; upload after you land.</P>
              {SUPPORT_EMAIL
                ? <Button testID="contact-support" icon="mail-outline" kind="plain" title={`Contact us: ${SUPPORT_EMAIL}`} onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} />
                : <View style={{ marginTop: space.sm }}><P muted>Support contact: coming before launch.</P></View>}
              {PRIVACY_URL ? <Button icon="lock-closed-outline" kind="plain" title="Privacy policy" onPress={() => Linking.openURL(PRIVACY_URL)} /> : null}
              {TERMS_URL ? <Button icon="document-text-outline" kind="plain" title="Terms of use" onPress={() => Linking.openURL(TERMS_URL)} /> : null}
              <View style={{ marginTop: space.md }}>
                <Text style={{ fontSize: 13, lineHeight: 19, color: colors.muted }}>Airport data: OurAirports (public domain). Contains data provided by the Government of Canada (Transport Canada, Canadian Civil Aircraft Register); not endorsed by the Government of Canada. US aircraft data: FAA. Map data from the map style's providers.</Text>
              </View>
            </Card>
          </Section>

          <Section title="Account">
            <Card>
              <Button title="Sign out" kind="plain" icon="log-out-outline" onPress={() => supabase.auth.signOut()} />
              {confirmDelete
                ? <Button title="Yes, delete my account and every flight" kind="danger" onPress={deleteAccount} />
                : <Button title="Delete account" kind="danger" icon="trash-outline" onPress={() => setConfirmDelete(true)} />}
            </Card>
          </Section>
        </Column>
      </ScrollView>
    </Screen>
  );
}
