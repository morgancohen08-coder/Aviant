import Ionicons from '@expo/vector-icons/Ionicons';
import { compactNumber } from '@airspace/core';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View, type TextInputProps, type ViewStyle } from 'react-native';
import { colors, radius, space, type, WIDE } from '../theme';
import { PRESS_SPRING, SPRING, useStill } from '../lib/motion';
import { t } from '../lib/i18n';
import { serverText } from '../lib/serverText';

/** Springy press: shrinks a touch under the finger and springs back. */
export function usePress(to = 0.96) {
  const still = useStill();
  const v = useRef(new Animated.Value(1)).current;
  const go = (x: number) => () => { if (!still) Animated.spring(v, { ...PRESS_SPRING, toValue: x }).start(); };
  return { scale: v, onPressIn: go(to), onPressOut: go(1) };
}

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
  return <View pointerEvents="box-none" style={{ width: '100%', maxWidth: 720, alignSelf: 'center' }}>{children}</View>;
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
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: space.lg + 4, zIndex: 1, position: 'relative' }}>
        <Text accessibilityRole="header" style={{ fontSize: 13, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.muted }}>{title}</Text>
        {right}
      </View>
      <View style={{ marginTop: -space.sm }}>{children}</View>
    </View>
  );
}

/** A simple top bar with a back button, for screens pushed over the tabs. */
export function TopBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.md, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.line }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={onBack} hitSlop={12} style={{ padding: 4 }}>
        <Ionicons name="chevron-back" size={24} color={colors.accent} />
      </Pressable>
      <Text style={[type.h, { color: colors.text, flex: 1, fontWeight: "800" }]} numberOfLines={1}>{title}</Text>
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={[type.title, { color: colors.text, marginBottom: space.sm }]}>{children}</Text>;
}

export function H({ children }: { children: ReactNode }) {
  return <Text style={[type.h, { color: colors.text, marginBottom: space.md }]}>{children}</Text>;
}

export function P({ children, muted, center }: { children: ReactNode; muted?: boolean; center?: boolean }) {
  return <Text style={[type.body, { color: muted ? colors.muted : colors.text }, center ? { textAlign: 'center' } : null]}>{children}</Text>;
}

export function Button({ title, onPress, disabled, kind = 'primary', testID, icon }: {
  title: string; onPress: () => void; disabled?: boolean; kind?: 'primary' | 'plain' | 'danger'; testID?: string; icon?: IconName;
}) {
  const fg = kind === 'primary' ? colors.accentText : kind === 'danger' ? colors.danger : colors.accent;
  const press = usePress();
  return (
    <Animated.View style={{ marginTop: space.md, transform: [{ scale: press.scale }] }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={title}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        disabled={disabled}
        style={({ pressed }) => [{
          backgroundColor: kind === 'primary' ? colors.accent : 'transparent',
          borderWidth: kind === 'primary' ? 0 : 1.5, borderColor: kind === 'danger' ? colors.danger : colors.line,
          paddingVertical: 15, paddingHorizontal: 18, borderRadius: radius.button,
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        }]}
      >
        {icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
        <Text style={{ color: fg, fontSize: 16, fontWeight: '700' }}>{title}</Text>
      </Pressable>
    </Animated.View>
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
  // Main choices get a pill that slides between options; secondary filters
  // (scrolling chip rows) just change colour.
  const slide = !scroll;
  const still = useStill();
  // Narrow phones (iPhone SE, mini) get slightly tighter chips so a main choice stays on one line.
  const narrow = useWindowDimensions().width < 400;
  const [boxes, setBoxes] = useState<Record<string, { x: number; y: number; width: number; height: number }>>({});
  const box = boxes[value];
  const pos = useRef({ x: new Animated.Value(0), y: new Animated.Value(0), w: new Animated.Value(0), h: new Animated.Value(0) }).current;
  const placed = useRef(false);
  useEffect(() => {
    if (!slide || !box) return;
    if (still || !placed.current) {
      pos.x.setValue(box.x); pos.y.setValue(box.y); pos.w.setValue(box.width); pos.h.setValue(box.height);
      placed.current = true; return;
    }
    const cfg = { ...SPRING, useNativeDriver: false };
    Animated.parallel([
      Animated.spring(pos.x, { ...cfg, toValue: box.x }), Animated.spring(pos.y, { ...cfg, toValue: box.y }),
      Animated.spring(pos.w, { ...cfg, toValue: box.width }), Animated.spring(pos.h, { ...cfg, toValue: box.height }),
    ]).start();
  }, [slide, box?.x, box?.y, box?.width, box?.height, still]);
  const bubbled = slide && !!box;
  const row = (
    <View testID={testID} style={{ flexDirection: 'row', flexWrap: scroll ? 'nowrap' : 'wrap', gap: space.sm, marginHorizontal: floating || scroll ? space.lg : 0, marginTop: space.md, ...(floating ? { alignSelf: 'center' } : {}) }}>
      {bubbled ? (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', left: pos.x, top: pos.y, width: pos.w, height: pos.h, borderRadius: radius.pill,
          backgroundColor: soft ? colors.accentSoft : colors.accent, borderWidth: 1.5, borderColor: colors.accent,
          shadowColor: colors.accent, shadowOpacity: soft ? 0 : 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 3 },
        }} />
      ) : null}
      {options.map((o) => {
        const on = value === o.value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            onLayout={slide ? (e) => { const l = e.nativeEvent.layout; setBoxes((b) => ({ ...b, [o.value]: { x: l.x, y: l.y, width: l.width, height: l.height } })); } : undefined}
            style={({ pressed }) => ({
              flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
              flexGrow: floating || scroll ? 0 : 1,
              paddingVertical: 10, paddingHorizontal: narrow ? 12 : 16, borderRadius: radius.pill,
              borderWidth: 1.5, borderColor: on ? colors.accent : colors.line,
              backgroundColor: on ? (bubbled ? 'transparent' : soft ? colors.accentSoft : colors.accent) : bubbled && !floating ? 'transparent' : colors.card,
              opacity: pressed && !on ? 0.7 : 1,
              shadowColor: '#000', shadowOpacity: floating ? 0.12 : 0, shadowRadius: 8, shadowOffset: { width: 0, height: 2 },
            })}
          >
            {o.icon ? <Ionicons name={o.icon} size={16} color={on ? (soft ? colors.accent : colors.accentText) : colors.text} /> : null}
            <Text style={{ fontSize: narrow ? 14 : 15, fontWeight: '700', color: on ? (soft ? colors.accent : colors.accentText) : colors.text }}>{o.label}</Text>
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
      <Text testID={testID} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[type.title, type.number, { color: tint ?? colors.text }]}>{typeof value === 'number' ? compactNumber(value) : value}</Text>
      <Text numberOfLines={1} style={[type.small, { color: colors.muted, fontWeight: '600' }]}>{label}</Text>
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

/** An error under a form. Server messages (database errors raised in English) are translated when we know them. */
export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text style={{ color: colors.danger, marginVertical: space.sm, fontWeight: '600' }}>{typeof children === 'string' ? serverText(children) : children}</Text> : null;
}
