/**
 * The floating tab bar: a glass capsule with a bubble that slides to the tab
 * you're on, with a slight stretch while it moves.
 *
 * Material, best available first:
 * - iOS 26 and later: Apple's own Liquid Glass (expo-glass-effect), with an
 *   interactive glass bubble. Only visible on an iOS 26 device or simulator.
 * - Older iOS: a system blur (expo-blur).
 * - Web (also when installed on the Home Screen, where Apple's material isn't
 *   available to pages): clear CSS glass with a specular rim and edge glow.
 * - Android: a frosted, nearly opaque surface (blur on Android is still
 *   experimental and costly).
 * - Reduce transparency (iOS setting): a plain opaque surface everywhere.
 * Reduce motion (app or phone setting): the bubble jumps instead of sliding.
 *
 * Every screen size gets the same floating bar (centred, at most 560 wide).
 * Routes hidden with `href: null` are left out; they open from the map's menu.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { GlassContainer, GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { type BottomTabBarProps } from 'expo-router/tabs';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Animated, Platform, Pressable, Text, View } from 'react-native';
import { PRESS_SPRING, SPRING, useSolid, useStill } from '../lib/motion';
import { colors, scheme } from '../theme';

export const BAR_HEIGHT = 66;
export const BAR_GAP = 10;
/** Room a screen leaves at the bottom so nothing hides under the bar. */
export const barSpace = (bottomInset: number) => BAR_HEIGHT + BAR_GAP * 2 + bottomInset;

const nativeGlass = (() => {
  if (Platform.OS !== 'ios') return false;
  try { return isLiquidGlassAvailable() && isGlassEffectAPIAvailable(); } catch { return false; }
})();

/** Which material the bar uses on this device; shown in Settings for honesty. */
export const glassMaterial = (solid: boolean) =>
  solid ? 'solid' : nativeGlass ? 'liquid-glass' : Platform.OS === 'android' ? 'frosted' : 'blur';

export default function GlassTabBar(props: BottomTabBarProps) {
  return <FloatingBar {...props} />;
}

function FloatingBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const still = useStill();
  const solid = useSolid();
  const material = glassMaterial(solid);
  const [width, setWidth] = useState(0);
  // Pages with `href: null` (Challenges, Shop) live in the map's menu, not the bar.
  const visible = state.routes.filter((r) => (descriptors[r.key]?.options.tabBarItemStyle as { display?: string } | undefined)?.display !== 'none');
  const n = visible.length;
  const slot = width / Math.max(1, n);
  const current = visible.findIndex((r) => r.key === state.routes[state.index]?.key);
  const x = useRef(new Animated.Value(0)).current;
  const stretch = useRef(new Animated.Value(1)).current;
  const placed = useRef(false);

  useEffect(() => {
    if (!slot || current < 0) return;
    const to = current * slot;
    if (still || !placed.current) { x.setValue(to); stretch.setValue(1); placed.current = true; return; }
    // Stretch a little in the direction of travel, then settle: the "liquid" feel.
    Animated.parallel([
      Animated.spring(x, { ...SPRING, toValue: to }),
      Animated.sequence([
        Animated.timing(stretch, { toValue: 1.12, duration: 110, useNativeDriver: SPRING.useNativeDriver }),
        Animated.spring(stretch, { ...SPRING, toValue: 1 }),
      ]),
    ]).start();
  }, [current, slot, still, x, stretch]);

  const dark = scheme === 'dark';
  const bubbleInset = 5;
  const bubbleStyle = { position: 'absolute' as const, top: bubbleInset, bottom: bubbleInset, left: 3, width: Math.max(0, slot - 6), borderRadius: 999 };
  const moving = { transform: [{ translateX: x }, { scaleX: stretch }] };

  let surface: ReactNode;
  let bubble: ReactNode;
  if (material === 'liquid-glass') {
    surface = <GlassView glassEffectStyle="regular" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: 999 }} />;
    bubble = (
      <Animated.View pointerEvents="none" style={[bubbleStyle, moving]}>
        <GlassView glassEffectStyle="clear" isInteractive tintColor={colors.accentSoft} style={{ flex: 1, borderRadius: 999 }} />
      </Animated.View>
    );
  } else {
    surface = material === 'blur' && Platform.OS === 'web'
      // Web: CSS glass, as close to Liquid Glass as a web page can get (pages
      // can't use Apple's material, even installed on the Home Screen). Clear
      // rather than frosted: a lighter blur with extra saturation and brightness,
      // a bright specular rim strongest on the top-left edge, and a soft inner
      // glow at the edges where real glass bends the light.
      ? <>
          <View style={{
            position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: 999,
            backgroundColor: dark ? 'rgba(16,20,32,0.58)' : 'rgba(255,255,255,0.30)',
            backdropFilter: dark ? 'blur(6px) saturate(170%) brightness(0.85)' : 'blur(5px) saturate(180%) brightness(1.08)',
            boxShadow: dark
              ? 'inset 2px 2px 1px rgba(255,255,255,0.28), inset -1.5px -1.5px 1px rgba(255,255,255,0.12), inset 0 0 24px 2px rgba(255,255,255,0.10)'
              : 'inset 2px 2px 1px rgba(255,255,255,0.95), inset -1.5px -1.5px 1px rgba(255,255,255,0.6), inset 0 0 28px 4px rgba(255,255,255,0.75)',
          } as object} />
          {/* The sheen: light catching the upper half of the capsule. */}
          <View pointerEvents="none" style={{
            position: 'absolute', top: 0, left: 0, right: 0, height: '55%', borderTopLeftRadius: 999, borderTopRightRadius: 999,
            backgroundImage: dark
              ? 'linear-gradient(180deg, rgba(255,255,255,0.10), rgba(255,255,255,0))'
              : 'linear-gradient(180deg, rgba(255,255,255,0.55), rgba(255,255,255,0))',
          } as object} />
        </>
      : material === 'blur'
      ? <BlurView intensity={Platform.OS === 'web' ? 40 : 80} tint={dark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: 999, overflow: 'hidden', backgroundColor: dark ? 'rgba(20,24,34,0.62)' : 'rgba(255,255,255,0.66)' }} />
      : <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: 999, backgroundColor: material === 'solid' ? colors.card : dark ? 'rgba(24,28,38,0.96)' : 'rgba(255,255,255,0.96)' }} />;
    bubble = (
      <Animated.View pointerEvents="none" style={[bubbleStyle, moving, Platform.OS === 'web' ? {
        boxShadow: dark ? 'inset 0 1px 0 rgba(255,255,255,0.22), 0 4px 14px rgba(0,0,0,0.35)' : 'inset 0 1px 0 rgba(255,255,255,1), inset 0 -2px 6px rgba(26,92,255,0.10), 0 4px 14px rgba(26,92,255,0.18)',
      } as object : null, {
        backgroundColor: colors.accentSoft,
        borderWidth: 1, borderColor: dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.9)',
        shadowColor: colors.accent, shadowOpacity: material === 'solid' ? 0 : 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 3 },
      }]} />
    );
  }

  const bar = (
    <View
      style={{
        height: BAR_HEIGHT, borderRadius: 999,
        borderWidth: 1, borderColor: material === 'solid' ? colors.line : dark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.75)',
        shadowColor: '#0B1430', shadowOpacity: dark ? 0.45 : 0.14, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 10,
        ...(Platform.OS === 'web' ? { overflow: 'hidden' as const } : {}),
      }}
    >
      {surface}
      <View testID="tab-bubble-track" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} role="tablist" style={{ flex: 1, flexDirection: 'row' }}>
        {slot && current >= 0 ? bubble : null}
        {visible.map((route) => {
          const { options } = descriptors[route.key]!;
          const focused = route.key === state.routes[state.index]?.key;
          const label = typeof options.tabBarLabel === 'string' ? options.tabBarLabel : options.title ?? route.name;
          const onPress = () => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
              navigateToTab(route.key);
            }
          };
          return (
            <TabItem key={route.key} label={label} focused={focused} still={still} onPress={onPress} dot={options.tabBarBadge !== undefined}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
              testID={options.tabBarButtonTestID} icon={options.tabBarIcon} />
          );
        })}
      </View>
    </View>
  );

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingTop: BAR_GAP, paddingBottom: Math.max(insets.bottom, BAR_GAP) }}>
      <View style={{ width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        {material === 'liquid-glass' ? <GlassContainer spacing={8}>{bar}</GlassContainer> : bar}
      </View>
    </View>
  );
}

type IconFn = BottomTabBarProps['descriptors'][string]['options']['tabBarIcon'];

function TabItem({ label, focused, still, onPress, onLongPress, testID, icon, dot }: {
  label: string; focused: boolean; still: boolean; onPress: () => void; onLongPress: () => void; testID?: string; icon: IconFn; dot?: boolean;
}) {
  const press = useRef(new Animated.Value(1)).current;
  const lift = useRef(new Animated.Value(focused ? 1 : 0)).current;
  useEffect(() => {
    if (still) { lift.setValue(focused ? 1 : 0); return; }
    Animated.spring(lift, { ...SPRING, toValue: focused ? 1 : 0 }).start();
  }, [focused, still, lift]);
  const to = (v: number) => () => { if (!still) Animated.spring(press, { ...PRESS_SPRING, toValue: v }).start(); };
  const tint = focused ? colors.accent : colors.muted;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: focused }}
      aria-selected={focused}
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={to(0.88)}
      onPressOut={to(1)}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
    >
      <Animated.View style={{ alignItems: 'center', transform: [{ scale: Animated.multiply(press, lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] })) }] }}>
        <View>
          {icon ? icon({ focused, color: tint, size: 23 }) : <Ionicons name="ellipse" size={23} color={tint} />}
          {dot ? <View testID="tab-dot" style={{ position: 'absolute', top: -1, right: -4, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.rival, borderWidth: 1.5, borderColor: colors.card }} /> : null}
        </View>
        <Text numberOfLines={1} style={{ fontSize: 10.5, lineHeight: 14, marginTop: 2, fontWeight: focused ? '800' : '600', color: tint }}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

/** Space a full-bleed screen (the map) keeps clear at the bottom for the bar. */
export function useBarRoom() {
  const insets = useSafeAreaInsets();
  return barSpace(insets.bottom);
}
