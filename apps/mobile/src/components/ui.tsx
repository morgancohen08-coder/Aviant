import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View, type TextInputProps, type ViewStyle } from 'react-native';
import { colors, radius, type, WIDE } from '../theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export const Icon = ({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) =>
  <Ionicons name={name} size={size} color={color ?? colors.text} />;

/** Wide screens (iPad, desktop browsers): content is centred and capped so lines stay readable. */
export function useWide() {
  return useWindowDimensions().width >= WIDE;
}

export function Screen({ children }: { children: ReactNode }) {
  return <View style={{ flex: 1, backgroundColor: colors.bg }}>{children}</View>;
}

/** A centred column for scrolling content: full width on phones, 720 pt on iPad. */
export function Column({ children }: { children: ReactNode }) {
  return <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center' }}>{children}</View>;
}

export function Card({ children, style, testID }: { children: ReactNode; style?: ViewStyle; testID?: string }) {
  return (
    <View testID={testID} style={[{
      backgroundColor: colors.card, borderRadius: radius.card, padding: 16, marginHorizontal: 16, marginTop: 12,
      borderWidth: 1, borderColor: colors.line,
      shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1,
    }, style]}>{children}</View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={[type.title, { color: colors.text, marginBottom: 4 }]}>{children}</Text>;
}

export function H({ children }: { children: ReactNode }) {
  return <Text style={[type.h, { color: colors.text, marginBottom: 6 }]}>{children}</Text>;
}

export function P({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <Text style={[type.body, { color: muted ? colors.muted : colors.text }]}>{children}</Text>;
}

export function Button({ title, onPress, disabled, kind = 'primary', testID, icon }: {
  title: string; onPress: () => void; disabled?: boolean; kind?: 'primary' | 'plain' | 'danger'; testID?: string; icon?: IconName;
}) {
  const fg = kind === 'primary' ? colors.accentText : kind === 'danger' ? colors.danger : colors.accent;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [{
        backgroundColor: kind === 'primary' ? colors.accent : 'transparent',
        borderWidth: kind === 'primary' ? 0 : 1.5, borderColor: kind === 'danger' ? colors.danger : colors.line,
        paddingVertical: 13, paddingHorizontal: 16, borderRadius: radius.button, marginTop: 8,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.98 : 1 }],
      }]}
    >
      {icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
      <Text style={{ color: fg, fontSize: 16, fontWeight: '700' }}>{title}</Text>
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { label, ...rest } = props;
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={[type.small, { color: colors.muted, marginBottom: 4, fontWeight: '600' }]}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        style={{ borderWidth: 1.5, borderColor: colors.line, borderRadius: 12, padding: 12, fontSize: 16, color: colors.text, backgroundColor: colors.raised }}
        accessibilityLabel={label}
        {...rest}
      />
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange, floating, scroll }: {
  value: T; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; floating?: boolean; scroll?: boolean;
}) {
  const row = (
    <View style={{ flexDirection: 'row', flexWrap: scroll ? 'nowrap' : 'wrap', gap: 6, marginHorizontal: 16, marginTop: 12, ...(floating ? { alignSelf: 'center' } : {}) }}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 6,
              paddingVertical: 9, paddingHorizontal: 14, borderRadius: radius.pill,
              borderWidth: 1.5, borderColor: on ? colors.accent : colors.line,
              backgroundColor: on ? colors.accent : colors.card,
              shadowColor: '#000', shadowOpacity: floating ? 0.12 : 0, shadowRadius: 8, shadowOffset: { width: 0, height: 2 },
            }}
          >
            {o.icon ? <Ionicons name={o.icon} size={16} color={on ? colors.accentText : colors.text} /> : null}
            <Text style={{ fontSize: 15, fontWeight: '700', color: on ? colors.accentText : colors.text }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  return scroll ? <ScrollView horizontal showsHorizontalScrollIndicator={false}>{row}</ScrollView> : row;
}

/** A big number with a label: hexes, airports, flights. */
export function Stat({ value, label, testID, tint }: { value: string | number; label: string; testID?: string; tint?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 90, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line }}>
      <Text testID={testID} style={[type.title, type.number, { color: tint ?? colors.text }]}>{value}</Text>
      <Text style={[type.small, { color: colors.muted, fontWeight: '600' }]}>{label}</Text>
    </View>
  );
}

export function Chip({ label, icon, tint }: { label: string; icon?: IconName; tint?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: colors.accentSoft, alignSelf: 'center' }}>
      {icon ? <Ionicons name={icon} size={14} color={tint ?? colors.accent} /> : null}
      <Text style={{ fontSize: 13, fontWeight: '700', color: tint ?? colors.accent }}>{label}</Text>
    </View>
  );
}

export const Loading = () => <ActivityIndicator style={{ margin: 24 }} color={colors.accent} />;

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text style={{ color: colors.danger, marginVertical: 8, fontWeight: '600' }}>{children}</Text> : null;
}
