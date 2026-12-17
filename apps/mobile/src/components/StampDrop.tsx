/**
 * Stamp animations for new airports.
 * - StampDrop: during the reveal, a stamp drops onto the screen with a thud as
 *   the route reaches a new airport, then lifts away.
 * - StampCollect: when you leave the reveal, the screen dims and each new
 *   stamp drops into your collection, then it closes by itself (tap to skip).
 * With reduced motion the stamps appear without movement.
 */
import * as Haptics from 'expo-haptics';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, Text, View } from 'react-native';
import { space, type } from '../theme';
import Stamp, { stampTilt } from './Stamp';
import { t, tn } from '../lib/i18n';

export interface DropAirport { ident: string; name: string }

const thud = () => { if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); };

function useDrop(still: boolean, delay = 0, onLanded?: () => void) {
  const v = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    if (still) { onLanded?.(); return; }
    const a = Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: 420, easing: Easing.bezier(0.2, 0.9, 0.3, 1.25), useNativeDriver: Platform.OS !== 'web' }),
    ]);
    a.start(({ finished }) => { if (finished) { thud(); onLanded?.(); } });
    return () => a.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still, delay]);
  return v;
}

/** One stamp dropping over the reveal map. Calls onDone when it has lifted away. */
export function StampDrop({ airport, still, onDone }: { airport: DropAirport; still: boolean; onDone: () => void }) {
  const out = useRef(new Animated.Value(1)).current;
  const v = useDrop(still, 0, () => {
    Animated.timing(out, { toValue: 0, delay: still ? 900 : 1100, duration: 260, useNativeDriver: Platform.OS !== 'web' }).start(() => onDone());
  });
  const tilt = stampTilt(airport.ident);
  return (
    <View pointerEvents="none" testID="stamp-drop" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{
        opacity: Animated.multiply(v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }), out),
        transform: [
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-80, 0] }) },
          { scale: v.interpolate({ inputRange: [0, 1], outputRange: [2.4, 1] }) },
          { rotate: v.interpolate({ inputRange: [0, 1], outputRange: [`${tilt - 18}deg`, '0deg'] }) },
        ],
        // Round, so the shadow follows the stamp instead of drawing a square box (web turns this into box-shadow).
        borderRadius: 999,
        shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 18, shadowOffset: { width: 0, height: 8 },
      }}>
        <Stamp ident={airport.ident} name={airport.name} date="NEW" size={170} />
      </Animated.View>
    </View>
  );
}

function CollectedStamp({ airport, index, still, size }: { airport: DropAirport; index: number; still: boolean; size: number }) {
  const v = useDrop(still, 350 + index * 380);
  return (
    <Animated.View style={{
      opacity: v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
      transform: [
        { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-140, 0] }) },
        { scale: v.interpolate({ inputRange: [0, 1], outputRange: [2, 1] }) },
      ],
    }}>
      <Stamp testID="collected-stamp" ident={airport.ident} name={airport.name} date="Collected" size={size} />
    </Animated.View>
  );
}

/** The dimmed "added to your collection" moment when leaving the reveal. */
export function StampCollect({ airports, still, onDone }: { airports: DropAirport[]; still: boolean; onDone: () => void }) {
  const dim = useRef(new Animated.Value(still ? 1 : 0)).current;
  const finished = useRef(false);
  const finish = () => { if (!finished.current) { finished.current = true; onDone(); } };
  useEffect(() => {
    if (!still) Animated.timing(dim, { toValue: 1, duration: 260, useNativeDriver: Platform.OS !== 'web' }).start();
    const t = setTimeout(finish, (still ? 1600 : 350 + airports.length * 380 + 1500));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const size = airports.length > 4 ? 110 : 140;
  return (
    <Animated.View testID="stamp-collect" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: dim }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Continue')} onPress={finish}
        style={{ flex: 1, backgroundColor: 'rgba(6, 10, 24, 0.88)', alignItems: 'center', justifyContent: 'center', padding: space.xl }}>
        <Text style={[type.title, { color: '#FFFFFF', textAlign: 'center' }]}>
          {tn(airports.length, 'New stamp in your passport', '{n} new stamps in your passport')}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.lg, marginTop: space.xl, maxWidth: 520 }}>
          {airports.map((a, i) => <CollectedStamp key={a.ident} airport={a} index={i} still={still} size={size} />)}
        </View>
        <Text style={{ color: 'rgba(255,255,255,0.7)', marginTop: space.xl, fontWeight: '600' }}>{t('Tap to continue')}</Text>
      </Pressable>
    </Animated.View>
  );
}
