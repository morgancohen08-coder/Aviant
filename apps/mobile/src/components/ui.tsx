import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View, type TextInputProps, type ViewStyle } from 'react-native';
import { colors, radius, space, type, WIDE } from '../theme';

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
      backgroundColor: colors.card, borderRadius: radius.card, padding: space.lg, marginHorizontal: space.lg, marginTop: space.lg,
      borderWidth: 1, borderColor: colors.line,
      shadowColor: '#0E1526', shadowOpacity: 0.05, shadowRadius: 16, shadowOffset: { width: 0, height: 4 }, elevation: 1,
    }, style]}>{children}</View>
  );
}

/** A group of cards under a small heading, with room above it. */
export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <View style={{ marginTop: space.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: space.lg + 4 }}>
        <Text accessibilityRole="header" style={{ fontSize: 13, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.muted }}>{title}</Text>
        {right}
      </View>
      <View style={{ marginTop: -space.sm }}>{children}</View>
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={[type.title, { color: colors.text, marginBottom: space.sm }]}>{children}</Text>;
}

export function H({ children }: { children: ReactNode }) {
  return <Text style={[type.h, { color: colors.text, marginBottom: space.md }]}>{children}</Text>;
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
        paddingVertical: 15, paddingHorizontal: 18, borderRadius: radius.button, marginTop: space.md,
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
    <View style={{ marginTop: space.md, marginBottom: space.md }}>
      <Text style={[type.small, { color: colors.muted, marginBottom: space.sm, fontWeight: '600' }]}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        style={{ borderWidth: 1.5, borderColor: colors.line, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 14, fontSize: 16, color: colors.text, backgroundColor: colors.raised }}
        accessibilityLabel={label}
        {...rest}
      />
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange, floating, scroll, testID, soft }: {
  value: T; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; floating?: boolean; scroll?: boolean; testID?: string;
  /** Lighter selected state, for secondary filters under a main choice. */
  soft?: boolean;
}) {
  const row = (
    <View testID={testID} style={{ flexDirection: 'row', flexWrap: scroll ? 'nowrap' : 'wrap', gap: space.sm, marginHorizontal: floating || scroll ? space.lg : 0, marginTop: space.md, ...(floating ? { alignSelf: 'center' } : {}) }}>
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
              flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
              flexGrow: floating || scroll ? 0 : 1,
              paddingVertical: 10, paddingHorizontal: 16, borderRadius: radius.pill,
              borderWidth: 1.5, borderColor: on ? colors.accent : colors.line,
              backgroundColor: on ? (soft ? colors.accentSoft : colors.accent) : colors.card,
              shadowColor: '#000', shadowOpacity: floating ? 0.12 : 0, shadowRadius: 8, shadowOffset: { width: 0, height: 2 },
            }}
          >
            {o.icon ? <Ionicons name={o.icon} size={16} color={on ? (soft ? colors.accent : colors.accentText) : colors.text} /> : null}
            <Text style={{ fontSize: 15, fontWeight: '700', color: on ? (soft ? colors.accent : colors.accentText) : colors.text }}>{o.label}</Text>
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
    <View style={{ flex: 1, minWidth: 96, paddingVertical: space.md + 2, paddingHorizontal: space.md + 2, borderRadius: 16, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line }}>
      <Text testID={testID} style={[type.title, type.number, { color: tint ?? colors.text }]}>{value}</Text>
      <Text style={[type.small, { color: colors.muted, fontWeight: '600' }]}>{label}</Text>
    </View>
  );
}

export function Chip({ label, icon, tint }: { label: string; icon?: IconName; tint?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.accentSoft, alignSelf: 'center' }}>
      {icon ? <Ionicons name={icon} size={14} color={tint ?? colors.accent} /> : null}
      <Text style={{ fontSize: 13, fontWeight: '700', color: tint ?? colors.accent }}>{label}</Text>
    </View>
  );
}

export const Loading = () => <ActivityIndicator style={{ margin: 24 }} color={colors.accent} />;

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text style={{ color: colors.danger, marginVertical: space.sm, fontWeight: '600' }}>{children}</Text> : null;
}
