import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, useWindowDimensions, View } from 'react-native';
import { Card, ErrorText, H, Icon, Title } from '../components/ui';
import Sheet from '../components/Sheet';
import { supabase } from '../lib/supabase';
import Stamp from '../components/Stamp';
import { colors, space } from '../theme';
import { t, tn } from '../lib/i18n';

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
    <Sheet title={t('Your passport')} testID="passport-sheet">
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
              <Title>{tn(stamps.length, '{n} airport collected', '{n} airports collected')}</Title>
            </View>
            <ErrorText>{error}</ErrorText>
          </Card>
        }
        ListEmptyComponent={<Card><H>{t('Your passport is empty')}</H></Card>}
        renderItem={({ item }) => (
          <View style={{ flex: 1 / cols, padding: 14, marginTop: 4 }}>
            <Stamp testID="stamp" ident={item.airport_ident} name={item.airports?.name} date={item.first_time.slice(0, 10)} />
          </View>
        )}
      />
    </Sheet>
  );
}
