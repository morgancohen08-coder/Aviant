/**
 * Settings (opened from Profile): how the app looks (appearance, home-screen
 * icon colour, motion), your public details
 * and privacy, notifications, blocked pilots, and the account itself.
 */
import { emblemOrDefault } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { APP_NAME, PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL } from '../brand';
import Emblem from '../components/Emblem';
import TwoStepSettings from '../components/TwoStepSettings';
import { Button, Card, Column, ErrorText, Field, H, P, Screen, Segmented, Section, TopBar } from '../components/ui';
import { setBlocked, useBlocks } from '../lib/blocks';
import { setReturnTab, takeReturnTab } from '../lib/returnTab';
import { updateSettings, useSettings, type Appearance } from '../lib/settings';
import { supabase } from '../lib/supabase';
import { colors, space, type } from '../theme';
import { APP_ICONS, canChangeIcon, currentIcon, iconNote, setIcon } from '../lib/appIcon';
import { ICON_PREVIEWS } from '../lib/appIconPreviews';
import { syncHomeSpot, useHomeSpot } from '../lib/daylight';
import AirportPicker, { type AirportChoice } from '../components/AirportPicker';
import PushSettings from '../components/PushSettings';
import { disablePush } from '../lib/push';
import { LANG_NAMES, LANGS, t, tMaybe, type LangSetting } from '../lib/i18n';

// A new home airport can switch Auto between light and dark, which re-renders
// the app from the root and remounts this screen: "Saved." survives that here.
let justSaved = false;

export default function Settings() {
  const settings = useSettings();
  const [name, setName] = useState('');
  const [home, setHome] = useState<AirportChoice | null>(null);
  const [optIn, setOptIn] = useState(false);
  const [findable, setFindable] = useState(false);
  const [privateAccount, setPrivateAccount] = useState(true);
  const [shareMap, setShareMap] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(() => justSaved);
  const alive = useRef(true);
  useEffect(() => { justSaved = false; return () => { alive.current = false; }; }, []);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reviewer, setReviewer] = useState(false);
  const [admin, setAdmin] = useState(false);
  // Save stays off until your profile has loaded, so a slow or failed load can never blank your name.
  const [loaded, setLoaded] = useState(false);
  const blocks = useBlocks();

  // Reloaded each time the tab opens: the opt-in can also be turned on from the map.
  useFocusEffect(useCallback(() => {
    let live = true;
    const load = (tries: number) => {
      supabase.from('profiles').select('display_name, home_airport, competitive_opt_in, discoverable, private_account, share_map').single().then(({ data }) => {
        if (!live) return;
        if (!data) { if (tries > 0) setTimeout(() => live && load(tries - 1), 1000); else setError(t('Couldn’t load your profile. Check your connection and open Settings again.')); return; }
        setName(data.display_name); setHome(null);
        if (data.home_airport) supabase.from('airports').select('ident, name, municipality, region').eq('ident', data.home_airport).maybeSingle().then(({ data: a }) => { if (live) setHome(a ? a as AirportChoice : { ident: data.home_airport!, name: '', municipality: '', region: '' }); }); setOptIn(data.competitive_opt_in); setFindable(data.discoverable); setPrivateAccount(data.private_account); setShareMap(data.share_map);
        setLoaded(true); setError('');
      });
    };
    load(3);
    blocks.reload();
    supabase.rpc('is_reviewer').then(({ data }) => setReviewer(data === true));
    supabase.rpc('is_admin').then(({ data }) => setAdmin(data === true));
    return () => { live = false; };
  }, [blocks.reload]));

  const save = async () => {
    setError(''); setSaved(false);
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles')
      .update({ display_name: name.trim(), home_airport: home?.ident ?? null, competitive_opt_in: optIn, discoverable: findable, private_account: privateAccount, share_map: shareMap })
      .eq('id', u.user!.id);
    if (e) { setError(e.message); return; }
    setSaved(true);
    justSaved = true; setReturnTab('settings');
    await syncHomeSpot().catch(() => {});
    // Still here after React has committed: no remount happened, so forget both.
    setTimeout(() => { if (alive.current) { justSaved = false; takeReturnTab(); } }, 0);
  };
  const deleteAccount = async () => {
    const { error: e } = await supabase.rpc('delete_my_account');
    if (e) setError(e.message); else await supabase.auth.signOut();
  };
  // Changing the look re-renders the whole app; come back here afterwards.
  const look = (patch: Parameters<typeof updateSettings>[0]) => { setReturnTab('settings'); updateSettings(patch); };
  const spot = useHomeSpot();
  const autoNote = spot
    ? t('Auto: light by day, dark at night at {code}.', { code: spot.ident })
    : t('Auto: follows your phone.');
  const iconsWork = canChangeIcon();
  const [icon, setIconState] = useState(currentIcon);
  const [iconError, setIconError] = useState('');
  const pickIcon = async (id: string) => {
    if (!iconsWork) return;
    setIconError('');
    try { await setIcon(id); setIconState(id); } catch { setIconError(t("Your phone didn't let us change the icon. Try again in a moment.")); }
  };

  return (
    <Screen>
      <TopBar title={t('Settings')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
        <Column>
          <Section title={t('Look')}>
            <Card>
              <H>{t('Appearance')}</H>
              <Segmented testID="appearance" value={settings.appearance} onChange={(v: Appearance) => look({ appearance: v })} options={[
                { value: 'system', label: t('Auto'), icon: 'partly-sunny-outline' },
                { value: 'light', label: t('Light'), icon: 'sunny-outline' },
                { value: 'dark', label: t('Dark'), icon: 'moon-outline' },
              ]} />
              <Text testID="auto-note" style={[type.small, { color: colors.muted, marginTop: space.sm }]}>{autoNote}</Text>
              <View style={{ height: space.lg }} />
              <H>{t('Language')}</H>
              <Segmented testID="language" value={settings.language} onChange={(v: LangSetting) => look({ language: v })} options={[
                { value: 'system' as LangSetting, label: t('Auto') },
                ...LANGS.map((l) => ({ value: l as LangSetting, label: LANG_NAMES[l] })),
              ]} />
              <View style={{ height: space.lg }} />
              <H>{t('App icon')}</H>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md }}>
                {APP_ICONS.map((i) => {
                  const on = icon === i.id;
                  return (
                    <Pressable key={i.id} testID={`icon-${i.id}`} accessibilityRole="button" accessibilityLabel={t('{name} app icon', { name: tMaybe(i.name) })} accessibilityState={{ selected: on, disabled: !iconsWork }}
                      onPress={() => pickIcon(i.id)}
                      style={{ alignItems: 'center', gap: 6, opacity: iconsWork || on ? 1 : 0.85 }}>
                      <View style={{ padding: 3, borderRadius: 19, borderWidth: 2.5, borderColor: on ? colors.accent : 'transparent' }}>
                        <Image source={ICON_PREVIEWS[i.id]} accessibilityIgnoresInvertColors alt="" style={{ width: 58, height: 58, borderRadius: 14 }} />
                      </View>
                      <Text style={{ fontSize: 12, fontWeight: on ? '800' : '600', color: on ? colors.accent : colors.muted }}>{tMaybe(i.name)}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {iconNote() ? <Text testID="icon-note" style={[type.small, { color: colors.muted, marginTop: space.sm }]}>{t(iconNote()!)}</Text> : null}
              <ErrorText>{iconError}</ErrorText>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.lg }}>
                <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>{t('Reduce motion')}</Text>
                <Switch accessibilityLabel={t('Reduce motion')} value={settings.reduceMotion} onValueChange={(v) => updateSettings({ reduceMotion: v })} />
              </View>
            </Card>
          </Section>

          <Section title={t('Your pilot profile')}>
            <Card>
              <Field label={t('Display name')} value={name} onChangeText={setName} />
              <AirportPicker testID="settings-home" label={t('Home airport')} value={home} onChange={setHome} />
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: space.sm }}>
                <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>{t('Show me on the competitive map and boards')}</Text>
                <Switch accessibilityLabel={t('Show me on the competitive map and boards')} value={optIn} onValueChange={setOptIn} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: space.sm }}>
                <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>{t('Let other pilots find my profile')}</Text>
                <Switch accessibilityLabel={t('Let other pilots find my profile')} value={findable} onValueChange={setFindable} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: space.sm }}>
                <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>{t('Private account: approve who follows me')}</Text>
                <Switch testID="private-account" accessibilityLabel={t('Private account: approve who follows me')} value={privateAccount} onValueChange={setPrivateAccount} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: space.sm }}>
                <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>{t('Show my map on my profile')}</Text>
                <Switch testID="share-map" accessibilityLabel={t('Show my map on my profile')} value={shareMap} onValueChange={setShareMap} />
              </View>
              <Button testID="open-followers" title={t('Followers and requests')} kind="plain" icon="people-outline" onPress={() => router.push('/followers')} />
              <ErrorText>{error}</ErrorText>
              {saved ? <P muted>{t('Saved.')}</P> : null}
              <Button testID="save-profile" title={loaded ? t('Save') : t('Loading…')} onPress={save} disabled={!loaded} />
            </Card>
          </Section>

          <PushSettings />

          {blocks.list.length || reviewer ? (
            <Section title={t('Safety')}>
              {blocks.list.length ? (
                <Card testID="blocked-pilots">
                  <H>{t('Blocked pilots')}</H>
                  {blocks.list.map((b) => (
                    <View key={b.seed} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
                      <Emblem emblem={emblemOrDefault(b.emblem, b.seed)} name={b.display_name} size={34} ring={colors.card} />
                      <Text style={{ flex: 1, color: colors.text, fontSize: 15 }}>{b.display_name}</Text>
                      <View style={{ width: 120 }}><Button title={t('Unblock')} kind="plain" onPress={async () => { await setBlocked(b.seed, false); blocks.reload(); }} /></View>
                    </View>
                  ))}
                </Card>
              ) : null}
              {reviewer ? (
                <Card>
                  <H>{t('Reviewer')}</H>
                  <Button testID="open-review" title={t('Review held flights')} kind="plain" icon="shield-checkmark-outline" onPress={() => router.push('/review')} />
                </Card>
              ) : null}
              {admin ? (
                <Card>
                  <H>{t('Admin')}</H>
                  <Button testID="open-admin" title={t('Stats')} kind="plain" icon="stats-chart-outline" onPress={() => router.push('/admin')} />
                </Card>
              ) : null}
            </Section>
          ) : null}

          <Section title={t('About {app}', { app: APP_NAME })}>
            <Card>
              {SUPPORT_EMAIL
                ? <Button testID="contact-support" icon="mail-outline" kind="plain" title={t('Contact us: {email}', { email: SUPPORT_EMAIL })} onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} />
                : <View style={{ marginTop: space.sm }}><P muted>{t('Support contact: coming before launch.')}</P></View>}
              {PRIVACY_URL ? <Button icon="lock-closed-outline" kind="plain" title={t('Privacy policy')} onPress={() => Linking.openURL(PRIVACY_URL)} /> : null}
              {TERMS_URL ? <Button icon="document-text-outline" kind="plain" title={t('Terms of use')} onPress={() => Linking.openURL(TERMS_URL)} /> : null}
              <View style={{ marginTop: space.md }}>
                <Text style={{ fontSize: 13, lineHeight: 19, color: colors.muted }}>{t("Airport data: OurAirports (public domain). Contains data provided by the Government of Canada (Transport Canada, Canadian Civil Aircraft Register); not endorsed by the Government of Canada. US aircraft data: FAA. Map data from the map style's providers.")}</Text>
              </View>
            </Card>
          </Section>

          <Section title={t('Two-step sign-in')}>
            <Card><TwoStepSettings /></Card>
          </Section>

          <Section title={t('Account')}>
            <Card>
              <Button title={t('Sign out')} kind="plain" icon="log-out-outline" onPress={async () => {
                // This device stops getting the account's notifications first (it needs to be signed in to do that).
                await disablePush().catch(() => {});
                await supabase.auth.signOut();
              }} />
              {confirmDelete
                ? <Button title={t('Yes, delete my account and every flight')} kind="danger" onPress={deleteAccount} />
                : <Button title={t('Delete account')} kind="danger" icon="trash-outline" onPress={() => setConfirmDelete(true)} />}
            </Card>
          </Section>
        </Column>
      </ScrollView>
    </Screen>
  );
}
