/** A region's name on the map: a small pill you can tap to zoom in and see who holds it. */
import { Pressable, Text } from 'react-native';
import { colors } from '../theme';

export default function RegionLabel({ name, selected, onPress }: { name: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable testID="region-label" accessibilityRole="button" accessibilityLabel={`${name} region`} hitSlop={10} onPress={onPress}
      style={({ pressed }) => ({
        paddingVertical: 4, paddingHorizontal: 10, borderRadius: 999,
        backgroundColor: selected ? colors.accent : colors.card, borderWidth: 1, borderColor: selected ? colors.accent : colors.line,
        shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, opacity: pressed ? 0.8 : 0.95,
      })}>
      <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '800', color: selected ? colors.accentText : colors.text, letterSpacing: 0.2 }}>{name}</Text>
    </Pressable>
  );
}
