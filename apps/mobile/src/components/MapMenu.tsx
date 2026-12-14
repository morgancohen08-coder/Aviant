/**
 * The map's hub button: Aviant's hex mark in a round blue button that fans out
 * into the pages that aren't in the tab bar (Challenges, Shop, the passport…),
 * so the bar keeps only the everyday tabs. The fan opens over a light veil;
 * tap outside or the button again to close. Under Reduce motion it just appears.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Modal, Platform, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { colors, scheme } from '../theme';
import { SPRING, useStill } from '../lib/motion';
import { useGiftReady } from '../lib/gift';
import Logo from './Logo';
import type { IconName } from './ui';

export interface MenuItem { label: string; icon: IconName; href: Href; testID: string; dot?: boolean }

/**
 * What the fan holds, left to right. To add a page (the shop's "My hexes" is
 * next), add a line here; up to seven fit.
 */
export const MENU_ITEMS: Omit<MenuItem, 'dot'>[] = [
  { label: 'Challenges', icon: 'trophy', href: '/challenges', testID: 'menu-challenges' },
  { label: 'Shop', icon: 'bag-handle', href: '/shop', testID: 'menu-shop' },
  { label: 'Passport', icon: 'ribbon', href: '/airports', testID: 'menu-passport' },
  { label: 'Pilots', icon: 'people', href: '/pilots', testID: 'menu-pilots' },
  { label: 'Add flights', icon: 'cloud-upload', href: '/get-flights-in', testID: 'menu-add-flights' },
];

const BUTTON = 64;
const ITEM = 54;

export default function MapMenu() {
  const still = useStill();
  const giftReady = useGiftReady();
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  // Where the button is on screen, so the fan opens around it.
  const [at, setAt] = useState({ x: 0, y: 0 });
  const hubRef = useRef<ComponentRef<typeof View>>(null);
  const t = useRef(new Animated.Value(0)).current;
  const items: MenuItem[] = MENU_ITEMS.map((m) => ({ ...m, dot: m.href === '/challenges' && giftReady }));

  useEffect(() => {
    if (open) setShown(true);
    if (still) { t.setValue(open ? 1 : 0); if (!open) setShown(false); return; }
    Animated.spring(t, { ...SPRING, toValue: open ? 1 : 0 }).start(({ finished }) => { if (finished && !open) setShown(false); });
  }, [open, still]);

  // An arc above the button, from lower left round to lower right.
  const radius = Math.min(150, (width - ITEM) / 2 - 8);
  const n = items.length;
  const spot = (i: number) => {
    const a = Math.PI * (0.95 - (0.9 * i) / Math.max(1, n - 1));
    return { x: radius * Math.cos(a), y: -radius * Math.sin(a) - 18 };
  };
  // Open at once and place the fan when the measurement comes back: waiting for
  // it to open could leave a tap with no effect (seen on web while the map settles).
  const toggle = () => {
    if (open) { setOpen(false); return; }
    setOpen(true);
    hubRef.current?.measureInWindow((x: number, y: number, w: number, h: number) => setAt({ x: x + w / 2, y: y + h / 2 }));
  };
  // Leaving the map closes the menu outright, so no half-closed (invisible) menu
  // is left over to swallow the next tap when you come back.
  useFocusEffect(useCallback(() => () => { t.stopAnimation(); t.setValue(0); setOpen(false); setShown(false); }, [t]));
  const go = (href: Href) => { setOpen(false); router.navigate(href as never); };
  const dark = scheme === 'dark';

  const hub = (inModal: boolean) => (
    <Pressable testID={inModal ? 'map-menu-close' : 'map-menu'} accessibilityRole="button" accessibilityLabel={open ? 'Close menu' : 'Menu'} accessibilityState={{ expanded: open }}
      onPress={toggle}
      style={({ pressed }) => ({
        width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: colors.accent, borderWidth: 3, borderColor: colors.card,
        shadowColor: colors.accent, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8,
        transform: [{ scale: pressed ? 0.94 : 1 }],
      })}>
      <Animated.View style={{ position: 'absolute', opacity: t.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), transform: [{ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) }] }}>
        <Logo size={38} tone="white" />
      </Animated.View>
      <Animated.View style={{ position: 'absolute', opacity: t, transform: [{ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '0deg'] }) }] }}>
        <Ionicons name="close" size={30} color={colors.accentText} />
      </Animated.View>
      {giftReady && !open ? <View testID="map-menu-dot" style={{ position: 'absolute', top: 2, right: 2, width: 13, height: 13, borderRadius: 7, backgroundColor: colors.rival, borderWidth: 2, borderColor: colors.card }} /> : null}
    </Pressable>
  );

  return (
    <>
      <View ref={hubRef} style={{ alignSelf: 'center', opacity: shown ? 0 : 1 }} collapsable={false}>{hub(false)}</View>
      <Modal transparent visible={shown} animationType="none" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <Pressable testID="map-menu-veil" accessibilityRole="button" accessibilityLabel="Close menu" onPress={() => setOpen(false)} style={{ flex: 1 }}>
          <Animated.View style={{ position: 'absolute', inset: 0, opacity: t, backgroundColor: dark ? 'rgba(6,10,22,0.55)' : 'rgba(14,21,38,0.28)',
            ...(Platform.OS === 'web' ? { backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' } : {}) } as never} />
        </Pressable>
        <View pointerEvents="box-none" style={{ position: 'absolute', left: at.x - BUTTON / 2, top: at.y - BUTTON / 2, width: BUTTON, height: BUTTON }}>
          {items.map((m, i) => {
            const p = spot(i);
            return (
              <Animated.View key={m.testID} style={{
                position: 'absolute', top: (BUTTON - ITEM) / 2, left: (BUTTON - 96) / 2, alignItems: 'center', width: 96,
                opacity: t, transform: [
                  { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, p.x] }) },
                  { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, p.y] }) },
                  { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
                ],
              }}>
                <Pressable testID={m.testID} accessibilityRole="button" accessibilityLabel={m.dot ? `${m.label}, daily reward ready` : m.label} onPress={() => go(m.href)}
                  style={({ pressed }) => ({
                    width: ITEM, height: ITEM, borderRadius: ITEM / 2, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line,
                    shadowColor: '#0B1430', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6,
                    transform: [{ scale: pressed ? 0.92 : 1 }],
                  })}>
                  <Ionicons name={m.icon} size={25} color={colors.accent} />
                  {m.dot ? <View style={{ position: 'absolute', top: 2, right: 2, width: 11, height: 11, borderRadius: 6, backgroundColor: colors.rival, borderWidth: 2, borderColor: colors.card }} /> : null}
                </Pressable>
                <Text numberOfLines={1} style={{ marginTop: 5, fontSize: 12, fontWeight: '800', color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 4 }}>{m.label}</Text>
              </Animated.View>
            );
          })}
          {hub(true)}
        </View>
      </Modal>
    </>
  );
}
