import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors } from '../brand';

export function Screen({ children }: { children: ReactNode }) {
  return <View style={s.screen}>{children}</View>;
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={s.card}>{children}</View>;
}

export function H({ children }: { children: ReactNode }) {
  return <Text style={s.h}>{children}</Text>;
}

export function P({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <Text style={[s.p, muted && { color: colors.muted }]}>{children}</Text>;
}

export function Button({ title, onPress, disabled, kind = 'primary', testID }: { title: string; onPress: () => void; disabled?: boolean; kind?: 'primary' | 'plain' | 'danger'; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={[s.btn, kind === 'plain' && s.btnPlain, kind === 'danger' && s.btnDanger, disabled && { opacity: 0.5 }]}
    >
      <Text style={[s.btnText, kind !== 'primary' && { color: kind === 'danger' ? colors.danger : colors.accent }]}>{title}</Text>
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { label, ...rest } = props;
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={s.input} accessibilityLabel={label} {...rest} />
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={s.seg}>
      {options.map((o) => (
        <Pressable key={o.value} accessibilityRole="button" onPress={() => onChange(o.value)} style={[s.segItem, value === o.value && s.segOn]}>
          <Text style={[s.segText, value === o.value && { color: colors.accentText }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export const Loading = () => <ActivityIndicator style={{ margin: 24 }} color={colors.accent} />;

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text style={{ color: colors.danger, marginVertical: 8 }}>{children}</Text> : null;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 16, marginHorizontal: 16, marginTop: 12, borderWidth: 1, borderColor: colors.line },
  h: { fontSize: 17, fontWeight: '600', color: colors.text, marginBottom: 6 },
  p: { fontSize: 15, color: colors.text, lineHeight: 21 },
  btn: { backgroundColor: colors.accent, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, alignItems: 'center', marginTop: 8 },
  btnPlain: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line },
  btnDanger: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.danger },
  btnText: { color: colors.accentText, fontSize: 16, fontWeight: '600' },
  label: { fontSize: 13, color: colors.muted, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 12, fontSize: 16, color: colors.text, backgroundColor: colors.card },
  seg: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginHorizontal: 16, marginTop: 12 },
  segItem: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  segOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  segText: { fontSize: 14, color: colors.text },
});
