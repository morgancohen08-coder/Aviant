/**
 * A page that opens over a blurred view of whatever was behind it (the map,
 * when it comes from the menu button), the same veil the menu uses. Tap the
 * blur or the close button to go back. The page slides up a little as it
 * opens; under Reduce motion it just appears, under Reduce transparency the
 * blur is a plain dim.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { router, useNavigation } from 'expo-router';
import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Platform, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SPRING, useSolid, useStill } from '../lib/motion';
import { colors, scheme, space, type } from '../theme';
import { t } from '../lib/i18n';

/** The dim over the blur; MapMenu uses the same. */
export const veilTint = () => (scheme === 'dark' ? 'rgba(6,10,22,0.55)' : 'rgba(14,21,38,0.28)');

/**
 * Close this page: pop it off the stack it is on. (router.back() would step
 * back through the tabs underneath instead, if they have history of their own.)
 */
export function useCloseSheet() {
  const nav = useNavigation();
  return () => { if (nav.canGoBack()) nav.goBack(); else router.replace('/'); };
}

/** The blurred veil, as a full-screen layer; `onPress` makes it a close button. */
export function Veil({ onPress, testID, opacity }: { onPress?: () => void; testID?: string; opacity?: Animated.Value | Animated.AnimatedInterpolation<number> }) {
  const solid = useSolid();
  const fill = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };
  const blur = solid ? null
    : Platform.OS === 'web'
      ? <View style={[fill, { backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' } as object]} />
      : <BlurView intensity={25} tint={scheme === 'dark' ? 'dark' : 'light'} style={fill} />;
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={t('Close')} onPress={onPress} style={fill}>
      <Animated.View style={[fill, { opacity: opacity ?? 1 }]}>
        {blur}
        <View style={[fill, { backgroundColor: solid ? (scheme === 'dark' ? 'rgba(6,10,22,0.8)' : 'rgba(14,21,38,0.5)') : veilTint() }]} />
      </Animated.View>
    </Pressable>
  );
}

export default function Sheet({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  const close = useCloseSheet();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const still = useStill();
  const anim = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    if (still) { anim.setValue(1); return; }
    Animated.spring(anim, { ...SPRING, toValue: 1 }).start();
  }, [still, anim]);
  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <Veil testID="sheet-veil" onPress={close} />
      <Animated.View testID={testID} style={{
        // A card floating on the blur, with the map showing all round it: tap any of it to go back.
        position: 'absolute', top: Math.max(insets.top + 56, height * 0.1), bottom: insets.bottom + 14, left: 12, right: 12,
        maxWidth: 720, marginHorizontal: 'auto',
        backgroundColor: colors.bg, borderRadius: 28, overflow: 'hidden',
        shadowColor: '#0B1430', shadowOpacity: 0.25, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 16,
        opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }],
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm }}>
          <Text style={[type.h, { color: colors.text, flex: 1, fontWeight: '800' }]} numberOfLines={1} accessibilityRole="header">{title}</Text>
          <Pressable testID="sheet-close" accessibilityRole="button" accessibilityLabel={t('Close')} onPress={close} hitSlop={12} style={{ padding: 8 }}>
            <Ionicons name="close-circle" size={28} color={colors.muted} />
          </Pressable>
        </View>
        <View style={{ flex: 1 }}>{children}</View>
      </Animated.View>
    </View>
  );
}
