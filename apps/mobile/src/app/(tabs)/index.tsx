import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { colors } from '../../brand';
import HexMap from '../../components/HexMap';
import { ErrorText, Screen } from '../../components/ui';
import { hexGeoJSON, type HexFeatures } from '../../lib/hexes';
import { supabase } from '../../lib/supabase';

/** The personal map: every hex the pilot has ever flown over. Works with one user. */
export default function MyMap() {
  const [hexes, setHexes] = useState<HexFeatures>(hexGeoJSON([]));
  const [error, setError] = useState('');

  useFocusEffect(useCallback(() => {
    supabase.from('personal_cells').select('cell::text').then(({ data, error: e }) => {
      if (e) setError(e.message);
      else setHexes(hexGeoJSON((data ?? []).map((r: { cell: string }) => r.cell)));
    });
  }, []));

  return (
    <Screen>
      <View style={{ flex: 1 }}>
        <HexMap hexes={hexes} />
      </View>
      <View style={{ padding: 12, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.card }}>
        <Text testID="hex-total" style={{ fontSize: 15, color: colors.text }}>
          {hexes.features.length === 0 ? 'No hexes yet. Upload a flight to start your map.' : `${hexes.features.length} hexes flown`}
        </Text>
        <ErrorText>{error}</ErrorText>
      </View>
    </Screen>
  );
}
