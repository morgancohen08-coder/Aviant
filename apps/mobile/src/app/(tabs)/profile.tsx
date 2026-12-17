/**
 * Your profile: banner and emblem, the title you wear, lifetime totals,
 * milestones (like achievements: all of them, earned and locked, with what
 * each unlocks), your passport of airport stamps, and your club.
 */
import FollowCounts from '../../components/FollowCounts';
import { followCounts } from '../../lib/social';
import { refreshBell } from '../../lib/notifications';
import { compactNumber, explorerLevel, milestones, nextTitle, rewardsFor, TITLES, titleLabel, unlockedRewards, type Milestone, type ProgressStats } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { colors, radius, space, type } from '../../theme';
import Banner from '../../components/Banner';
import BannerEditor, { type BannerChoice } from '../../components/BannerEditor';
import { AircraftAvatar, avatarKind } from '../../components/Aircraft';
import Emblem from '../../components/Emblem';
import ShareStory from '../../components/ShareStory';
import type { Story } from '../../components/StoryCard';
import Stamp from '../../components/Stamp';
import { gameName, localMilestone } from '../../lib/gameText';
import { useMyPilot } from '../../lib/pilot';
import { Button, Card, Chip, Column, ErrorText, Field, H, Icon, P, Screen, Section, type IconName } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import { t, tn } from '../../lib/i18n';

interface ClubRow { team_name: string; code: string; member_name: string; is_me: boolean; counts_from: string }
interface StampRow { airport_ident: string; first_time: string; airports: { name: string } | null }

const nf = (n: number) => compactNumber(n);

const BIO_MAX = 160;

export default function Profile() {
  const [bio, setBio] = useState('');
  const [follows, setFollows] = useState<{ followers: number; following: number } | null>(null);
  const [draftBio, setDraftBio] = useState('');
  const [editingBio, setEditingBio] = useState(false);
  const [bioError, setBioError] = useState('');
  const [name, setName] = useState('');
  const [draftName, setDraftName] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [nameError, setNameError] = useState('');
  const [beta, setBeta] = useState(false);
  const [wear, setWear] = useState<{ title: string | null; frame: string | null }>({ title: null, frame: null });
  const [colour, setColour] = useState<string | null>(null);
  const [club, setClub] = useState<ClubRow[]>([]);
  const [clubName, setClubName] = useState('');
  const [clubCode, setClubCode] = useState('');
  const [clubError, setClubError] = useState('');
  const [wearError, setWearError] = useState('');
  const [editingBanner, setEditingBanner] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [stats, setStats] = useState<ProgressStats | null>(null);
  const [stamps, setStamps] = useState<StampRow[]>([]);
  const [showAll, setShowAll] = useState(false);
  const pilot = useMyPilot();
  const all = stats ? milestones(stats).map(localMilestone) : [];
  const earned = all.filter((m) => m.earned);
  const unlocked = stats ? unlockedRewards(stats) : new Set<string>();
  // Locked ones closest to done come first, like an achievements list.
  const locked = all.filter((m) => !m.earned).sort((a, b) => b.progress - a.progress);
  const listed = showAll ? [...earned, ...locked] : [...earned.slice(-2), ...locked.slice(0, 4)];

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
  const equip = async (next: { title: string | null; frame: string | null }) => {
    setWearError('');
    const before = wear;
    setWear(next);
    const { error: e } = await supabase.rpc('equip_reward', { p_title: next.title, p_frame: next.frame });
    if (e) { setWear(before); setWearError(e.message); }
  };
  // The banner editor saves design and colour together; on any refusal nothing on screen changes.
  const saveBanner = async (next: BannerChoice): Promise<string | null> => {
    if (next.frame !== wear.frame) {
      const { error: e } = await supabase.rpc('equip_reward', { p_title: wear.title, p_frame: next.frame });
      if (e) return e.message;
      setWear({ ...wear, frame: next.frame });
    }
    if (next.colour !== colour) {
      const { error: e } = await supabase.rpc('equip_banner_colour', { p_colour: next.colour });
      if (e) return e.message;
      setColour(next.colour);
    }
    return null;
  };

  // Reloaded each time the tab opens.
  useFocusEffect(useCallback(() => {
    supabase.from('profiles').select('display_name, title_id, frame_id, colour_id, bio, beta_tester').single().then(({ data }) => {
      if (data) { setName(data.display_name); setWear({ title: data.title_id, frame: data.frame_id }); setColour(data.colour_id ?? null); setBio(data.bio ?? ''); setBeta(!!data.beta_tester); }
    });
    loadClub();
    followCounts().then(setFollows).catch(() => {});
    refreshBell();
    supabase.rpc('my_progress').then(({ data }) => { if (data) setStats(data as ProgressStats); });
    supabase.from('personal_airports').select('airport_ident, first_time, airports(name)').order('first_time', { ascending: false }).limit(4)
      .then(({ data }) => { if (data) setStamps(data as unknown as StampRow[]); });
  }, []));

  const saveBio = async () => {
    setBioError('');
    const next = draftBio.trim();
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles').update({ bio: next }).eq('id', u.user!.id);
    if (e) { setBioError(e.message); return; }
    setBio(next); setEditingBio(false);
  };
  const saveName = async () => {
    setNameError('');
    const next = draftName.trim();
    if (next.length < 2) { setNameError(t('Display names need at least 2 characters.')); return; }
    const { data: u } = await supabase.auth.getUser();
    const { error: e } = await supabase.from('profiles').update({ display_name: next }).eq('id', u.user!.id);
    if (e) { setNameError(e.message); return; }
    setName(next); setEditingName(false);
  };
  const title = gameName(titleLabel(wear.title));
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
        {/* Hero: banner (your frame), emblem (tap to redesign), name, title and level. */}
        <View style={{ marginHorizontal: space.lg, marginTop: space.lg }}>
          <Banner testID="profile-banner" frame={wear.frame} colour={colour}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
            <Pressable testID="edit-emblem" accessibilityRole="button" accessibilityLabel={t('Design your emblem')} onPress={() => router.push('/emblem')}>
              {pilot ? <Emblem emblem={pilot.emblem} name={name || pilot.name} size={104} ring={colors.card} /> : <View style={{ width: 104, height: 104 }} />}
              <View style={{ position: 'absolute', right: -4, bottom: -2, width: 34, height: 34, borderRadius: 17, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.card }}>
                <Icon name="brush" size={15} color={colors.accentText} />
              </View>
            </Pressable>
            {/* Your aircraft, as it flies on your map. */}
            {pilot ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('Choose your aircraft')} onPress={() => router.push('/emblem')}>
                <AircraftAvatar testID="profile-avatar" kind={avatarKind(pilot.emblem)} color={pilot.emblem.color} size={104} heading={20} />
              </Pressable>
            ) : null}
            </View>
            <Pressable testID="edit-banner" accessibilityRole="button" accessibilityLabel={t('Edit banner')} onPress={() => setEditingBanner(true)} hitSlop={8}
              style={{ position: 'absolute', top: space.sm, right: space.sm, width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.card }}>
              <Icon name="pencil" size={15} color={colors.accentText} />
            </Pressable>
          </Banner>
          <BannerEditor open={editingBanner} value={{ frame: wear.frame, colour }} unlocked={unlocked} hint={lockHint}
            onClose={() => setEditingBanner(false)} onSave={saveBanner}
            preview={pilot ? <Emblem emblem={pilot.emblem} name={name || pilot.name} size={104} ring={colors.card} /> : null} />
        </View>
        <View style={{ alignItems: 'center', paddingTop: space.md, paddingHorizontal: space.lg }}>
          {editingName ? (
            <View style={{ alignSelf: 'stretch' }}>
              <Card>
                <TextInput testID="name-input" accessibilityLabel={t('Display name')} value={draftName} onChangeText={(v) => setDraftName(v.slice(0, 40))} autoFocus autoCorrect={false}
                  onSubmitEditing={saveName} returnKeyType="done"
                  style={{ fontSize: 18, fontWeight: '700', color: colors.text, paddingVertical: space.sm }} />
                <ErrorText>{nameError}</ErrorText>
                <View style={{ flexDirection: 'row', gap: space.md }}>
                  <View style={{ flex: 1 }}><Button title={t('Cancel')} kind="plain" onPress={() => { setEditingName(false); setNameError(''); }} /></View>
                  <View style={{ flex: 1 }}><Button testID="name-save" title={t('Save')} icon="checkmark" onPress={saveName} /></View>
                </View>
              </Card>
            </View>
          ) : (
            <Pressable testID="profile-name" accessibilityRole="button" accessibilityLabel={t('Display name: {name}. Edit', { name })} onPress={() => { setDraftName(name); setEditingName(true); }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm }}>
              <Text style={[type.title, { color: colors.text, flexShrink: 1, textAlign: 'center' }]}>{name}</Text>
              <Icon name="pencil" size={16} color={colors.muted} />
            </Pressable>
          )}
          {title ? <Text testID="profile-title" style={{ color: colors.accent, fontWeight: '800', fontSize: 15, marginTop: space.xs, letterSpacing: 0.3 }}>{title}</Text> : null}
          {stats || beta ? (
            <View style={{ marginTop: space.md, flexDirection: 'row', gap: space.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
              {stats ? <Chip icon="compass" label={t('Explorer level {n}', { n: explorerLevel(stats.hexes).level })} /> : null}
              {beta ? <Chip icon="flask" label={t('Beta tester')} /> : null}
            </View>
          ) : null}
          {follows ? <FollowCounts followers={follows.followers} following={follows.following} onPress={() => router.push('/followers')} /> : null}
        </View>

        {/* Bio: a line or two about you, shown on your public profile if you turn that on. */}
        <View style={{ marginHorizontal: space.lg, marginTop: space.md }}>
          {editingBio ? (
            <Card>
              <TextInput testID="bio-input" accessibilityLabel={t('Bio')} value={draftBio} onChangeText={(v) => setDraftBio(v.slice(0, BIO_MAX))} multiline autoFocus
                placeholder={t("Where you fly, what you fly, what you're chasing…")} placeholderTextColor={colors.muted}
                style={{ minHeight: 84, fontSize: 16, lineHeight: 22, color: colors.text, textAlignVertical: 'top' }} />
              <Text style={[type.small, { color: colors.muted, textAlign: 'right' }]}>{draftBio.length}/{BIO_MAX}</Text>
              <ErrorText>{bioError}</ErrorText>
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <View style={{ flex: 1 }}><Button title={t('Cancel')} kind="plain" onPress={() => { setEditingBio(false); setBioError(''); }} /></View>
                <View style={{ flex: 1 }}><Button testID="bio-save" title={t('Save')} icon="checkmark" onPress={saveBio} /></View>
              </View>
            </Card>
          ) : (
            <Pressable testID="bio" accessibilityRole="button" accessibilityLabel={bio ? t('Bio: {bio}. Edit', { bio }) : t('Add a bio')} onPress={() => { setDraftBio(bio); setEditingBio(true); }}
              style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, justifyContent: 'center', paddingHorizontal: space.md, paddingVertical: space.sm }}>
              <Text style={{ fontSize: 15, lineHeight: 21, color: bio ? colors.text : colors.accent, fontWeight: bio ? '500' : '700', textAlign: 'center', flexShrink: 1 }}>{bio || t('Add a bio')}</Text>
              <Icon name="pencil" size={14} color={colors.muted} />
            </Pressable>
          )}
        </View>

        {stats ? (
          <Section title={t('Your totals')}>
            <Card testID="lifetime-stats">
              <ExplorerLevel hexes={stats.hexes} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Total icon="airplane" value={nf(stats.flights)} label={tn(stats.flights, 'flight', 'flights')} />
                <Total icon="grid" value={nf(stats.hexes)} label={t('hexes')} />
                <Total icon="ribbon" value={nf(stats.airports)} label={tn(stats.airports, 'airport', 'airports')} />
                <Total icon="navigate" value={nf(Math.round(stats.km / 1.852))} label={t('NM flown')} />
                <Total icon="time" value={String(stats.hours ?? 0)} label={t('hours aloft')} />
                <Total icon="sunny" value={nf(stats.days_flown ?? 0)} label={tn(stats.days_flown ?? 0, 'day flown', 'days flown')} />
                <Total icon="calendar" value={nf(stats.months_flown)} label={tn(stats.months_flown, 'month flown', 'months flown')} />
                <Total icon="flag" value={nf(stats.takeovers)} label={tn(stats.takeovers, 'takeover', 'takeovers')} />
                <Total icon="map" value={nf(stats.regions)} label={tn(stats.regions, 'region', 'regions')} />
                <Total icon="people" value={nf(stats.crew_flights)} label={t('as crew')} />
              </View>
              <Button testID="open-my-hexes" title={t('My hexes this month')} icon="stats-chart" kind="plain" onPress={() => router.push('/my-hexes')} />
            </Card>
          </Section>
        ) : null}

        {stats ? (
          <Section title={t('Milestones')} right={<Text testID="milestones-count" style={{ color: colors.muted, fontWeight: '700' }}>{t('{n} of {total}', { n: earned.length, total: all.length })}</Text>}>
            <Card testID="milestones">
              <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.line, marginBottom: space.md }}>
                <View style={{ height: 8, borderRadius: 4, width: `${Math.round((earned.length / Math.max(1, all.length)) * 100)}%`, backgroundColor: colors.accent }} />
              </View>
              {listed.map((m) => <Achievement key={m.id} m={m} share={m.earned && pilot ? {
                kind: 'milestone', kicker: t('Milestone unlocked'), headline: m.title.length > 14 ? '★' : m.title, subtitle: m.title.length > 14 ? m.title : m.goal,
                stats: [{ label: t('hexes'), value: String(stats.hexes) }, { label: t('airports'), value: String(stats.airports) }, { label: t('flights'), value: String(stats.flights) }],
                pilot,
              } : null} />)}
              <Button testID="milestones-all" title={showAll ? t('Show fewer') : t('Show all {n}', { n: all.length })} kind="plain" onPress={() => setShowAll((v) => !v)} />
            </Card>
          </Section>
        ) : null}

        {stats ? (
          <Section title={t('Title')}>
            <Card testID="wear">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Pick label={t('None')} on={!wear.title} onPress={() => equip({ ...wear, title: null })} />
                {TITLES.map((ti) => <Pick key={ti.id} testID={`title-${ti.id}`} label={gameName(ti.label)} level={ti.level} on={wear.title === ti.id} locked={!unlocked.has(ti.id)} hint={t('explorer level {n}', { n: ti.level })} onPress={() => equip({ ...wear, title: ti.id })} />)}
              </View>
              <ErrorText>{wearError}</ErrorText>
            </Card>
          </Section>
        ) : null}

        <Section title={t('Passport')} right={<Pressable testID="open-passport" accessibilityRole="button" accessibilityLabel={t('See all stamps')} hitSlop={8} style={{ paddingVertical: 8, paddingLeft: 8 }} onPress={() => router.push('/airports')}><Text style={{ color: colors.accent, fontWeight: '700' }}>{t('See all {n}', { n: stats?.airports ?? '' }).trim()}</Text></Pressable>}>
          <Card>
            {stamps.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'center' }}>
                {stamps.map((st) => <Stamp key={st.airport_ident} ident={st.airport_ident} name={st.airports?.name} date={st.first_time.slice(0, 10)} size={130} />)}
              </View>
            ) : <P muted>{t('No stamps yet.')}</P>}
          </Card>
        </Section>

        <Section title={t('Club')}>
        <Card>
          {club.length ? (
            <>
              <Text testID="club-name" style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{club[0]!.team_name}</Text>
              <P muted>{t('Club code:')} <Text testID="club-code" selectable style={{ fontWeight: '700', color: colors.text }}>{club[0]!.code}</Text></P>
              {club.map((m) => (
                <Text key={m.member_name + m.counts_from} style={{ fontSize: 15, color: colors.text, marginTop: 4 }}>
                  {m.member_name}{m.is_me ? t(' (you)') : ''}{Date.parse(m.counts_from) > Date.now() ? t(' · counts from {date}', { date: m.counts_from.slice(0, 10) }) : ''}
                </Text>
              ))}
              {confirmLeave
                ? <Button testID="leave-club-confirm" title={t('Yes, leave the club')} kind="danger" onPress={() => clubAction(() => supabase.rpc('leave_team'))} />
                : <Button title={t('Leave club')} kind="plain" onPress={() => setConfirmLeave(true)} />}
            </>
          ) : (
            <>
              <Field label={t('Club code')} value={clubCode} onChangeText={setClubCode} autoCapitalize="characters" />
              <Button testID="join-club" title={t('Join club')} disabled={!clubCode.trim()} onPress={() => clubAction(() => supabase.rpc('join_team', { p_code: clubCode }))} />
              <Field label={t('Or start a club: name')} value={clubName} onChangeText={setClubName} />
              <Button testID="create-club" title={t('Start club')} kind="plain" disabled={!clubName.trim()} onPress={() => clubAction(() => supabase.rpc('create_team', { p_name: clubName }))} />
            </>
          )}
          <ErrorText>{clubError}</ErrorText>
        </Card>
        </Section>
        </Column>
      </ScrollView>
    </Screen>
  );
}

function Total({ icon, value, label }: { icon: IconName; value: string; label: string }) {
  return (
    <View style={{ width: '30%', flexGrow: 1, minWidth: 96, padding: space.md, borderRadius: 16, backgroundColor: colors.raised }}>
      <Icon name={icon} size={18} color={colors.accent} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[type.h, type.number, { color: colors.text, marginTop: space.xs }]}>{value}</Text>
      <Text numberOfLines={1} style={[type.small, { color: colors.muted }]}>{label}</Text>
    </View>
  );
}

/** One achievement row: icon, name, goal, progress, and what it unlocks. */
function Achievement({ m, share }: { m: Milestone; share: Story | null }) {
  const rewards = rewardsFor(m);
  return (
    <View testID={`milestone-${m.id}`} style={{ flexDirection: 'row', gap: space.md, alignItems: 'center', paddingVertical: space.md, borderTopWidth: 1, borderColor: colors.line, opacity: m.earned ? 1 : 0.85 }}>
      <View style={{ width: 52, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: m.earned ? colors.accent : colors.raised, borderWidth: m.earned ? 0 : 1.5, borderColor: colors.line }}>
        <Icon name={(m.earned ? m.icon : `${m.icon}-outline`) as IconName} size={24} color={m.earned ? colors.accentText : colors.muted} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ fontWeight: '800', fontSize: 15, color: m.earned ? colors.text : colors.muted, flexShrink: 1 }}>{m.title}</Text>
          {m.earned ? <Icon name="checkmark-circle" size={16} color={colors.ok} /> : <Icon name="lock-closed" size={13} color={colors.muted} />}
        </View>
        <Text style={[type.small, { color: colors.muted }]}>{m.goal}</Text>
        {!m.earned ? (
          <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.line, marginTop: 6 }}>
            <View style={{ height: 5, borderRadius: 3, width: `${Math.round(m.progress * 100)}%`, backgroundColor: colors.accent }} />
          </View>
        ) : null}
        {rewards.map((r) => (
          <Text key={r.id} style={{ fontSize: 12, fontWeight: '700', color: colors.accent, marginTop: 4 }}>
            {r.kind === 'title' ? t('Title') : r.kind === 'colour' ? t('Banner colour') : t('Banner design')}: {gameName(r.label)}
          </Text>
        ))}
      </View>
      {share ? <ShareStory compact testID="milestone-share" label={t('Share "{title}"', { title: m.title })} story={share} /> : null}
    </View>
  );
}

/** For screen readers: which milestone opens a locked banner. */
const MILESTONE_TITLES = new Map(milestones({ flights: 0, hexes: 0, airports: 0, months_flown: 0, km: 0, takeovers: 0, regions: 0, crew_flights: 0, in_club: false }).map((m) => [m.id, m.title]));
const lockHint = (milestone: string) => gameName(MILESTONE_TITLES.get(milestone));

function Pick({ label, on, locked, onPress, testID, swatch, hint, level }: { label: string; on: boolean; locked?: boolean; onPress: () => void; testID?: string; swatch?: [string, string]; hint?: string; level?: number }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={locked ? (hint ? t('{label} (locked, unlocks with {hint})', { label, hint }) : t('{label} (locked)', { label })) : label} accessibilityState={{ selected: on, disabled: !!locked }} aria-selected={on} disabled={locked} onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1.5,
        borderColor: on ? colors.accent : colors.line, backgroundColor: on ? colors.accentSoft : colors.card, opacity: locked ? 0.45 : 1 }}>
      {swatch ? <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: swatch[0], borderWidth: 3, borderColor: swatch[1] }} /> : null}
      {locked ? <Icon name="lock-closed" size={12} color={colors.muted} /> : null}
      <Text style={{ fontWeight: '700', color: on ? colors.accent : colors.text }}>{label}</Text>
      {level ? <Text style={{ fontSize: 12, fontWeight: '800', color: colors.muted }}>{t('Lv {n}', { n: level })}</Text> : null}
    </Pressable>
  );
}

/** Progress to the next explorer level: a small badge and bar (it used to sit on the map; Morgan moved it here). */
function ExplorerLevel({ hexes }: { hexes: number }) {
  const lvl = explorerLevel(hexes);
  const upcoming = nextTitle(lvl.level);
  return (
    <View testID="explorer-level" accessible accessibilityLabel={t('Explorer level {n}, {left} new hexes to level {next}', { n: lvl.level, left: lvl.next - hexes, next: lvl.level + 1 })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: space.md }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.accentText, fontSize: 14, fontWeight: '900' }}>{lvl.level}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted }}>{t('{left} new hexes to level {next}', { left: lvl.next - hexes, next: lvl.level + 1 })}</Text>
        {upcoming ? <Text testID="next-title" style={{ fontSize: 13, fontWeight: '700', color: colors.accent, marginTop: 2 }}>{t('{title} at level {n}', { title: gameName(upcoming.label), n: upcoming.level })}</Text> : null}
        <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.line, marginTop: 5 }}>
          <View style={{ height: 4, borderRadius: 2, width: `${Math.round(lvl.progress * 100)}%`, backgroundColor: colors.accent }} />
        </View>
      </View>
    </View>
  );
}
