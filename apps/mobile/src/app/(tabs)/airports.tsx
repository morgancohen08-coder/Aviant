import { EMBLEM_COLORS } from '@airspace/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Text, useWindowDimensions, View } from 'react-native';
import { Card, ErrorText, H, Icon, P, Screen, Title } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import { colors } from '../../theme';

interface Stamp { airport_ident: string; first_time: string; airports: { name: string; municipality: string } | null }

const tint = (ident: string) => EMBLEM_COLORS[[...ident].reduce((a, c) => a + c.charCodeAt(0), 0) % EMBLEM_COLORS.length]!;
const tilt = (ident: string) => (([...ident].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 9) - 4);

/** The airport collection, as passport stamps: one for each airport landed at or departed from. */
export default function Airports() {
  const [stamps, setStamps] = useState<Stamp[]>([]);
  const [error, setError] = useState('');
  const { width } = useWindowDimensions();
  const cols = width >= 1000 ? 4 : width >= 700 ? 3 : 2;
  useFocusEffect(useCallback(() => {
    supabase.from('personal_airports').select('airport_ident, first_time, airports(name, municipality)').order('first_time', { ascending: false })
      .then(({ data, error: e }) => { if (e) setError(e.message); else setStamps(data as unknown as Stamp[]); });
  }, []));
  return (
    <Screen>
      <FlatList
        key={cols}
        data={stamps}
        numColumns={cols}
        keyExtractor={(s) => s.airport_ident}
        contentContainerStyle={{ width: '100%', maxWidth: 1000, alignSelf: 'center', paddingBottom: 24 }}
        columnWrapperStyle={{ paddingHorizontal: 10 }}
        ListHeaderComponent={
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon name="ribbon" size={28} color={colors.fresh} />
              <Title>{stamps.length} airports collected</Title>
            </View>
            <P muted>A full stop, departure or landing within 2 NM collects an airport. Touch-and-goes and low passes don't count.</P>
            <ErrorText>{error}</ErrorText>
          </Card>
        }
        ListEmptyComponent={<Card><H>Your passport is empty</H><P muted>Your first flight stamps the airports you leave from and land at.</P></Card>}
        renderItem={({ item }) => {
          const c = tint(item.airport_ident);
          return (
            <View style={{ flex: 1 / cols, padding: 6, marginTop: 6 }}>
              <View style={{ aspectRatio: 1, borderRadius: 999, borderWidth: 4, borderColor: c, alignItems: 'center', justifyContent: 'center', padding: 14, transform: [{ rotate: `${tilt(item.airport_ident)}deg` }], backgroundColor: colors.card }}>
                <View style={{ position: 'absolute', top: 6, left: 6, right: 6, bottom: 6, borderRadius: 999, borderWidth: 1.5, borderColor: c, borderStyle: 'dashed' }} />
                <Text testID="stamp" style={{ fontSize: 26, fontWeight: '900', color: c, letterSpacing: 1 }}>{item.airport_ident}</Text>
                <Text numberOfLines={2} style={{ fontSize: 12, fontWeight: '700', color: colors.text, textAlign: 'center', marginTop: 2 }}>{item.airports?.name}</Text>
                <Text style={{ fontSize: 11, fontWeight: '700', color: c, marginTop: 4 }}>{item.first_time.slice(0, 10)}</Text>
              </View>
            </View>
          );
        }}
      />
    </Screen>
  );
}
