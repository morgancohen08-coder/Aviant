import { crownTitle, explorerLevel, milestones, nextUp, type ProgressStats, type TitleStyle } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { APP_NAME, PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL } from '../../brand';
import { emblemOrDefault } from '@airspace/core';
import { setBlocked, useBlocks } from '../../lib/blocks';
import { colors, type } from '../../theme';
import Emblem from '../../components/Emblem';
import ShareStory from '../../components/ShareStory';
import { useMyPilot } from '../../lib/pilot';
import { Button, Card, Chip, Column, ErrorText, Field, H, Icon, P, Screen, Segmented, type IconName } from '../../components/ui';
import { supabase } from '../../lib/supabase';

interface ClubRow { team_name: string; code: string; member_name: string; is_me: boolean; counts_from: string }

export default function Profile() {
  const [name, setName] = useState('');
  const [home, setHome] = useState('');
  const [optIn, setOptIn] = useState(false);
  const [style, setStyle] = useState<TitleStyle>('neutral');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [club, setClub] = useState<ClubRow[]>([]);
  const [clubName, setClubName] = useState('');
  const [clubCode, setClubCode] = useState('');
  const [clubError, setClubError] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [reviewer, setReviewer] = useState(false);
  const [stats, setStats] = useState<ProgressStats | null>(null);
  const pilot = useMyPilot();
  const all = stats ? milestones(stats) : [];
  const earned = all.filter((m) => m.earned);
  // The most impressive earned milestone (last in each ladder is the hardest): offered as a share card.
  const latest = earned.length ? earned[earned.length - 1]! : null;

  const loadClub = async () => {
    const { data, error: e } = await supabase.rpc('my_team');
    if (e) setClubError(e.message); else setClub((data ?? []) as ClubRow[]);
  };
  const clubAction = async (run: () => PromiseLike<{ error: { message: string } | null }>) => {
    setClubError('');
    const { error: e } = await run();
    if (e) setClubError(e.message);
    else { setClubName(''); setClubCode(''); setConfirmLeave(false); await loadClub(); }
  };

  const blocks = useBlocks();
  // Reloaded each time the tab opens: the opt-in can also be turned on from the map.
  useFocusEffect(useCallback(() => {
    supabase.from('profiles').select('display_name, home_airport, competitive_opt_in, title_style').single().then(({ data }) => {
      if (!data) return;
      setName(data.display_name); setHome(data.home_airport ?? ''); setOptIn(data.competitive_opt_in); setStyle(data.title_style);
    });
    loadClub();
    blocks.reload();
    supabase.rpc('is_reviewer').then(({ data }) => setReviewer(data === true));
    supabase.rpc('my_progress').then(({ data }) => { if (data) setStats(data as ProgressStats); });
  }, []));

  const save = async () => {
    setError(''); setSaved(false);
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles')
      .update({ display_name: name.trim(), home_airport: home.trim().toUpperCase() || null, competitive_opt_in: optIn, title_style: style })
      .eq('id', u.user!.id);
    if (e) setError(e.message); else setSaved(true);
  };

  const deleteAccount = async () => {
    const { error: e } = await supabase.rpc('delete_my_account');
    if (e) setError(e.message); else await supabase.auth.signOut();
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <Column>
        {/* Hero: your emblem (tap to redesign), name and explorer level. */}
        <View style={{ alignItems: 'center', paddingTop: 24, paddingBottom: 4 }}>
          <Pressable testID="edit-emblem" accessibilityRole="button" accessibilityLabel="Design your emblem" onPress={() => router.push('/emblem')}>
            {pilot ? <Emblem emblem={pilot.emblem} name={pilot.name} size={112} ring={colors.card} /> : <View style={{ width: 112, height: 112 }} />}
            <View style={{ position: 'absolute', right: -4, bottom: -2, width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.bg }}>
              <Icon name="brush" size={16} color={colors.accentText} />
            </View>
          </Pressable>
          <Text style={[type.title, { color: colors.text, marginTop: 10 }]}>{name}</Text>
          {stats ? <Chip icon="compass" label={`Explorer level ${explorerLevel(stats.hexes).level} · ${stats.hexes} hexes · ${stats.airports} airports`} /> : null}
        </View>
        {stats ? (
          <Card testID="milestones">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <H>Milestones</H>
              <Text style={{ color: colors.muted, fontWeight: '700' }}>{earned.length} earned</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {nextUp(all).map((m) => (
                <View key={m.id} testID={`milestone-${m.id}`} style={{ width: '48%', flexGrow: 1, minWidth: 150, padding: 12, borderRadius: 14, backgroundColor: m.earned ? colors.accentSoft : colors.raised, borderWidth: 1.5, borderColor: m.earned ? colors.accent : colors.line }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Icon name={(m.earned ? m.icon : `${m.icon}-outline`) as IconName} size={18} color={m.earned ? colors.accent : colors.muted} />
                    <Text style={{ flex: 1, fontWeight: '800', color: colors.text }}>{m.title}</Text>
                    {m.earned ? <Icon name="checkmark-circle" size={18} color={colors.ok} /> : null}
                  </View>
                  <Text style={{ fontSize: 12, color: colors.muted, marginTop: 4 }}>{m.goal}</Text>
                  {!m.earned ? (
                    <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.line, marginTop: 8 }}>
                      <View style={{ height: 5, borderRadius: 3, width: `${Math.round(m.progress * 100)}%`, backgroundColor: colors.accent }} />
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
            {latest && pilot ? <ShareStory testID="milestone-share" label={`Share "${latest.title}"`} story={{
              kind: 'milestone', kicker: 'Milestone unlocked', headline: latest.title.length > 14 ? '★' : latest.title, subtitle: latest.title.length > 14 ? latest.title : latest.goal,
              stats: [{ label: 'hexes', value: String(stats.hexes) }, { label: 'airports', value: String(stats.airports) }, { label: 'flights', value: String(stats.flights) }],
              pilot,
            }} /> : null}
          </Card>
        ) : null}
        <Card>
          <H>Your profile</H>
          <Field label="Display name (shown on boards)" value={name} onChangeText={setName} />
          <Field label="Home airport (e.g. CYBW)" value={home} onChangeText={setHome} autoCapitalize="characters" />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 8 }}>
            <Text style={{ fontSize: 15, color: colors.text, flex: 1 }}>Show me on the competitive map and boards</Text>
            <Switch accessibilityLabel="Show me on the competitive map and boards" value={optIn} onValueChange={setOptIn} />
          </View>
          <P muted>Off by default. Your tracks and registrations are never shown to anyone.</P>
          <Text style={{ fontSize: 13, color: colors.muted, marginTop: 12 }}>How your titles read</Text>
          <Segmented value={style} onChange={setStyle} options={(['king', 'queen', 'neutral'] as const).map((v) => ({ value: v, label: [1, 2, 3].map((p) => crownTitle(p, v)).join(' / ') }))} />
          <ErrorText>{error}</ErrorText>
          {saved ? <P muted>Saved.</P> : null}
          <Button testID="save-profile" title="Save" onPress={save} />
        </Card>
        <Card>
          <H>Your club</H>
          {club.length ? (
            <>
              <Text testID="club-name" style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{club[0]!.team_name}</Text>
              <P muted>Club code: <Text testID="club-code" selectable style={{ fontWeight: '700', color: colors.text }}>{club[0]!.code}</Text>. Give it to pilots you want in the club.</P>
              {club.map((m) => (
                <Text key={m.member_name + m.counts_from} style={{ fontSize: 15, color: colors.text, marginTop: 4 }}>
                  {m.member_name}{m.is_me ? ' (you)' : ''}{Date.parse(m.counts_from) > Date.now() ? ` · counts from ${m.counts_from.slice(0, 10)}` : ''}
                </Text>
              ))}
              {confirmLeave
                ? <Button testID="leave-club-confirm" title="Yes, leave the club" kind="danger" onPress={() => clubAction(() => supabase.rpc('leave_team'))} />
                : <Button title="Leave club" kind="plain" onPress={() => setConfirmLeave(true)} />}
            </>
          ) : (
            <>
              <P muted>Fly with your flying club or friends on the club map. Each member who flies a hex adds a layer of armor; a rival pilot takes one off. New members count from the next Monday (Zulu). Only pilots on the competitive map add armor.</P>
              <Field label="Club code" value={clubCode} onChangeText={setClubCode} autoCapitalize="characters" />
              <Button testID="join-club" title="Join club" disabled={!clubCode.trim()} onPress={() => clubAction(() => supabase.rpc('join_team', { p_code: clubCode }))} />
              <Field label="Or start a club: name" value={clubName} onChangeText={setClubName} />
              <Button testID="create-club" title="Start club" kind="plain" disabled={!clubName.trim()} onPress={() => clubAction(() => supabase.rpc('create_team', { p_name: clubName }))} />
            </>
          )}
          <ErrorText>{clubError}</ErrorText>
        </Card>
        {reviewer ? (
          <Card>
            <H>Reviewer</H>
            <Button testID="open-review" title="Review held flights" kind="plain" onPress={() => router.push('/review')} />
          </Card>
        ) : null}
        {blocks.list.length ? (
          <Card testID="blocked-pilots">
            <H>Blocked pilots</H>
            <P muted>Hidden from your boards and crowns. They aren't told.</P>
            {blocks.list.map((b) => (
              <View key={b.seed} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }}>
                <Emblem emblem={emblemOrDefault(b.emblem, b.seed)} name={b.display_name} size={30} ring={colors.card} />
                <Text style={{ flex: 1, color: colors.text }}>{b.display_name}</Text>
                <Button title="Unblock" kind="plain" onPress={async () => { await setBlocked(b.seed, false); blocks.reload(); }} />
              </View>
            ))}
          </Card>
        ) : null}
        <Card>
          <H>About {APP_NAME}</H>
          <P muted>A game only: not for navigation and not an official logbook. Nothing to do in the cockpit; upload after you land.</P>
          {SUPPORT_EMAIL
            ? <Button testID="contact-support" icon="mail-outline" kind="plain" title={`Contact us: ${SUPPORT_EMAIL}`} onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} />
            : <P muted>Support contact: coming before launch.</P>}
          {PRIVACY_URL ? <Button icon="lock-closed-outline" kind="plain" title="Privacy policy" onPress={() => Linking.openURL(PRIVACY_URL)} /> : null}
          {TERMS_URL ? <Button icon="document-text-outline" kind="plain" title="Terms of use" onPress={() => Linking.openURL(TERMS_URL)} /> : null}
          <P muted>Airport data: OurAirports (public domain). Contains data provided by the Government of Canada (Transport Canada, Canadian Civil Aircraft Register); not endorsed by the Government of Canada. US aircraft data: FAA. Map data from the map style's providers.</P>
        </Card>
        <Card>
          <Button title="Sign out" kind="plain" onPress={() => supabase.auth.signOut()} />
          {confirmDelete
            ? <Button title="Yes, delete my account and every flight" kind="danger" onPress={deleteAccount} />
            : <Button title="Delete account" kind="danger" onPress={() => setConfirmDelete(true)} />}
        </Card>
        </Column>
      </ScrollView>
    </Screen>
  );
}
