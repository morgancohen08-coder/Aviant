/**
 * Settings (opened from Profile): how the app looks (appearance, home-screen
 * icon colour, motion), your public details
 * and privacy, blocked pilots, and the account itself.
 */
import { crownTitle, emblemOrDefault, type TitleStyle } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { APP_NAME, PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL } from '../brand';
import Emblem from '../components/Emblem';
import { Button, Card, Column, ErrorText, Field, H, P, Screen, Segmented, Section, TopBar } from '../components/ui';
import { setBlocked, useBlocks } from '../lib/blocks';
import { setReturnTab } from '../lib/returnTab';
import { updateSettings, useSettings, type Appearance } from '../lib/settings';
import { supabase } from '../lib/supabase';
import { colors, space, type } from '../theme';
import { APP_ICONS, canChangeIcon, currentIcon, setIcon } from '../lib/appIcon';
import { ICON_PREVIEWS } from '../lib/appIconPreviews';
import { syncHomeSpot, useHomeSpot } from '../lib/daylight';
import { glassMaterial } from '../components/GlassTabBar';
import { useSolid } from '../lib/motion';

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
  // Save stays off until your profile has loaded, so a slow or failed load can never blank your name.
  const [loaded, setLoaded] = useState(false);
  const blocks = useBlocks();

  // Reloaded each time the tab opens: the opt-in can also be turned on from the map.
  useFocusEffect(useCallback(() => {
    let live = true;
    const load = (tries: number) => {
      supabase.from('profiles').select('display_name, home_airport, competitive_opt_in, title_style, discoverable').single().then(({ data }) => {
        if (!live) return;
        if (!data) { if (tries > 0) setTimeout(() => live && load(tries - 1), 1000); else setError('Couldn’t load your profile. Check your connection and open Settings again.'); return; }
        setName(data.display_name); setHome(data.home_airport ?? ''); setOptIn(data.competitive_opt_in); setStyle(data.title_style); setFindable(data.discoverable);
        setLoaded(true); setError('');
      });
    };
    load(3);
    blocks.reload();
    supabase.rpc('is_reviewer').then(({ data }) => setReviewer(data === true));
    return () => { live = false; };
  }, [blocks.reload]));

  const save = async () => {
    setError(''); setSaved(false);
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles')
      .update({ display_name: name.trim(), home_airport: home.trim().toUpperCase() || null, competitive_opt_in: optIn, title_style: style, discoverable: findable })
      .eq('id', u.user!.id);
    if (e) setError(e.message); else { setSaved(true); syncHomeSpot(); }
  };
  const deleteAccount = async () => {
    const { error: e } = await supabase.rpc('delete_my_account');
    if (e) setError(e.message); else await supabase.auth.signOut();
  };
  // Changing the look re-renders the whole app; come back here afterwards.
  const look = (patch: Parameters<typeof updateSettings>[0]) => { setReturnTab('settings'); updateSettings(patch); };
  const spot = useHomeSpot();
  const autoNote = spot
    ? `Auto: light by day, dark at night at ${spot.ident}.`
    : 'Auto: follows your phone. Set a home airport below and Auto switches with day and night there.';
  const iconsWork = canChangeIcon();
  const [icon, setIconState] = useState(currentIcon);
  const [iconError, setIconError] = useState('');
  const pickIcon = async (id: string) => {
    if (!iconsWork) return;
    setIconError('');
    try { await setIcon(id); setIconState(id); } catch { setIconError("Your phone didn't let us change the icon. Try again in a moment."); }
  };

  return (
    <Screen>
      <TopBar title="Settings" onBack={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
        <Column>
          <Section title="Look">
            <Card>
              <H>Appearance</H>
              <Segmented value={settings.appearance} onChange={(v: Appearance) => look({ appearance: v })} options={[
                { value: 'system', label: 'Auto', icon: 'partly-sunny-outline' },
                { value: 'light', label: 'Light', icon: 'sunny-outline' },
                { value: 'dark', label: 'Dark', icon: 'moon-outline' },
              ]} />
              <Text testID="auto-note" style={[type.small, { color: colors.muted, marginTop: space.sm }]}>{autoNote}</Text>
              <View style={{ height: space.lg }} />
              <H>App icon</H>
              <P muted>The colour of the icon on your home screen.</P>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md }}>
                {APP_ICONS.map((i) => {
                  const on = icon === i.id;
                  return (
                    <Pressable key={i.id} testID={`icon-${i.id}`} accessibilityRole="button" accessibilityLabel={`${i.name} app icon`} accessibilityState={{ selected: on, disabled: !iconsWork }}
                      onPress={() => pickIcon(i.id)}
                      style={{ alignItems: 'center', gap: 6, opacity: iconsWork || on ? 1 : 0.85 }}>
                      <View style={{ padding: 3, borderRadius: 19, borderWidth: 2.5, borderColor: on ? colors.accent : 'transparent' }}>
                        <Image source={ICON_PREVIEWS[i.id]} accessibilityIgnoresInvertColors alt="" style={{ width: 58, height: 58, borderRadius: 14 }} />
                      </View>
                      <Text style={{ fontSize: 12, fontWeight: on ? '800' : '600', color: on ? colors.accent : colors.muted }}>{i.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {!iconsWork ? <Text testID="icon-note" style={[type.small, { color: colors.muted, marginTop: space.sm }]}>Changing the icon works in the installed app on your phone, not in a browser.</Text> : null}
              <ErrorText>{iconError}</ErrorText>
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
              <Button testID="save-profile" title={loaded ? 'Save' : 'Loading…'} onPress={save} disabled={!loaded} />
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
