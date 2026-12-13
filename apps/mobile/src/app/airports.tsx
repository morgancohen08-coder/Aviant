import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Text, useWindowDimensions, View } from 'react-native';
import { Card, ErrorText, H, Icon, P, Screen, Title, TopBar } from '../components/ui';
import { supabase } from '../lib/supabase';
import Stamp from '../components/Stamp';
import { colors, space } from '../theme';

interface Stamp { airport_ident: string; first_time: string; airports: { name: string; municipality: string } | null }


/** The airport collection (your passport), opened from Profile: one stamp for each airport landed at or departed from. */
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
      <TopBar title="Your passport" onBack={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} />
      <FlatList
        key={cols}
        data={stamps}
        numColumns={cols}
        keyExtractor={(s) => s.airport_ident}
        contentContainerStyle={{ width: '100%', maxWidth: 1000, alignSelf: 'center', paddingBottom: 24 }}
        columnWrapperStyle={{ paddingHorizontal: space.lg - 6 }}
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
        renderItem={({ item }) => (
          <View style={{ flex: 1 / cols, padding: 14, marginTop: 4 }}>
            <Stamp testID="stamp" ident={item.airport_ident} name={item.airports?.name} date={item.first_time.slice(0, 10)} />
          </View>
        )}
      />
    </Screen>
  );
}
