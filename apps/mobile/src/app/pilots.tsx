/**
 * Find pilots: search by display name (only pilots who chose to be found),
 * and the pilots you follow. Results open their public profile.
 */
import { emblemOrDefault, titleLabel } from '@airspace/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Emblem from '../components/Emblem';
import { Card, Column, ErrorText, Icon, P, Section } from '../components/ui';
import Sheet from '../components/Sheet';
import { supabase } from '../lib/supabase';
import { colors, radius, space, type } from '../theme';
import { t, tMaybe, tn } from '../lib/i18n';

interface PilotRow { seed: string; display_name: string; emblem: unknown; title_id: string | null; hexes: number; following?: boolean }

export default function Pilots() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PilotRow[] | null>(null);
  const [following, setFollowing] = useState<PilotRow[]>([]);
  const [error, setError] = useState('');
  useFocusEffect(useCallback(() => {
    supabase.rpc('my_following').then(({ data }) => setFollowing((data ?? []) as PilotRow[]));
  }, []));
  // Search as you type, after a short pause.
  useEffect(() => {
    if (q.trim().length < 2) { setResults(null); return; }
    const t = setTimeout(async () => {
      const { data, error: e } = await supabase.rpc('search_pilots', { p_query: q });
      if (e) setError(e.message); else { setError(''); setResults(data as PilotRow[]); }
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <Sheet title={t('Find pilots')} testID="pilots-sheet">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, margin: space.lg, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line }}>
            <Icon name="search" size={18} color={colors.muted} />
            <TextInput testID="pilot-search" value={q} onChangeText={setQ} placeholder={t('Search by name')} placeholderTextColor={colors.muted} autoCorrect={false} autoCapitalize="none"
              accessibilityLabel={t('Search pilots by name')} style={{ flex: 1, paddingVertical: 12, fontSize: 16, color: colors.text }} />
          </View>
          <ErrorText>{error}</ErrorText>
          {results ? (
            <Section title={t('Results')}>
              <Card>
                {results.length ? results.map((r) => <Row key={r.seed} r={r} />) : <P muted>{t('No pilots found.')}</P>}
              </Card>
            </Section>
          ) : null}
          <Section title={t('Following')}>
            <Card testID="following">
              {following.length ? following.map((r) => <Row key={r.seed} r={{ ...r, following: true }} />) : <P muted>{t('Nobody yet.')}</P>}
            </Card>
          </Section>
        </Column>
      </ScrollView>
    </Sheet>
  );
}

function Row({ r }: { r: PilotRow }) {
  const title = tMaybe(titleLabel(r.title_id));
  return (
    <Pressable testID="pilot-result" accessibilityRole="button" accessibilityLabel={`${r.display_name} profile`} onPress={() => router.push(`/pilot/${r.seed}`)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, opacity: pressed ? 0.7 : 1 })}>
      <Emblem emblem={emblemOrDefault(r.emblem, r.seed)} name={r.display_name} size={42} ring={colors.card} />
      <View style={{ flex: 1 }}>
        <Text style={[type.h, { color: colors.text }]}>{r.display_name}</Text>
        <Text style={[type.small, { color: colors.muted }]}>{title ? `${title} · ` : ''}{tn(r.hexes, '{n} hex', '{n} hexes')}</Text>
      </View>
      {r.following ? <Icon name="checkmark-circle" size={18} color={colors.accent} /> : null}
      <Icon name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}
