import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Text } from 'react-native';
import { colors } from '../../brand';
import { Card, ErrorText, H, P, Screen } from '../../components/ui';
import { supabase } from '../../lib/supabase';

interface Stamp { airport_ident: string; first_time: string; airports: { name: string; municipality: string } | null }

/** The airport collection: one stamp for each airport landed at or departed from. */
export default function Airports() {
  const [stamps, setStamps] = useState<Stamp[]>([]);
  const [error, setError] = useState('');
  useFocusEffect(useCallback(() => {
    supabase.from('personal_airports').select('airport_ident, first_time, airports(name, municipality)').order('first_time', { ascending: false })
      .then(({ data, error: e }) => { if (e) setError(e.message); else setStamps(data as unknown as Stamp[]); });
  }, []));
  return (
    <Screen>
      <FlatList
        data={stamps}
        keyExtractor={(s) => s.airport_ident}
        ListHeaderComponent={<Card><H>{stamps.length} airports collected</H><P muted>A full stop, departure or landing within 2 NM collects an airport. Touch-and-goes don't count.</P><ErrorText>{error}</ErrorText></Card>}
        renderItem={({ item }) => (
          <Card>
            <Text testID="stamp" style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{item.airport_ident}</Text>
            <P>{item.airports?.name}</P>
            <P muted>First visit {item.first_time.slice(0, 10)}</P>
          </Card>
        )}
      />
    </Screen>
  );
}
