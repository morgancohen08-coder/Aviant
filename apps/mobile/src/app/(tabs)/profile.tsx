import { explorerLevel, milestones, nextUp, type ProgressStats } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { colors, space, type } from '../../theme';
import Emblem from '../../components/Emblem';
import ShareStory from '../../components/ShareStory';
import { useMyPilot } from '../../lib/pilot';
import { Button, Card, Chip, Column, ErrorText, Field, H, Icon, P, Screen, type IconName } from '../../components/ui';
import { supabase } from '../../lib/supabase';

interface ClubRow { team_name: string; code: string; member_name: string; is_me: boolean; counts_from: string }

export default function Profile() {
  const [name, setName] = useState('');
  const [club, setClub] = useState<ClubRow[]>([]);
  const [clubName, setClubName] = useState('');
  const [clubCode, setClubCode] = useState('');
  const [clubError, setClubError] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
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

  // Reloaded each time the tab opens.
  useFocusEffect(useCallback(() => {
    supabase.from('profiles').select('display_name').single().then(({ data }) => { if (data) setName(data.display_name); });
    loadClub();
    supabase.rpc('my_progress').then(({ data }) => { if (data) setStats(data as ProgressStats); });
  }, []));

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
        </Column>
      </ScrollView>
    </Screen>
  );
}
