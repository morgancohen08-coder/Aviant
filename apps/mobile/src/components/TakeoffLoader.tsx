/**
 * Upload progress: the screen behind blurs, and the pilot's own aircraft rolls
 * down a runway as the progress bar. When the flight is scored it lifts off,
 * then the reveal opens. Under Reduce motion the aircraft just sits at its
 * spot on the runway and the reveal opens without the take-off.
 */
import { BlurView } from 'expo-blur';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Text, View, useWindowDimensions } from 'react-native';
import { colors, scheme, space } from '../theme';
import { useSolid, useStill } from '../lib/motion';
import { AircraftAvatar, type AircraftKind } from './Aircraft';
import { Button } from './ui';
import { N_, t } from '../lib/i18n';

export type TakeoffPhase = 'uploading' | 'scoring' | 'done';

const LABEL: Record<TakeoffPhase, string> = { uploading: N_('Uploading'), scoring: N_('Scoring your flight'), done: N_('Cleared for take-off') };
const native = Platform.OS !== 'web';

/** Where the roll has got to: quick while the file goes up, then a slow creep that never quite reaches the end until scoring is done. */
function useProgress(phase: TakeoffPhase) {
  const [p, setP] = useState(0);
  const since = useRef(Date.now());
  useEffect(() => { since.current = Date.now(); }, [phase]);
  useEffect(() => {
    if (phase === 'done') { setP(1); return; }
    const t = setInterval(() => {
      const s = (Date.now() - since.current) / 1000;
      setP(phase === 'uploading' ? 0.25 * (1 - Math.exp(-s / 1.5)) : 0.25 + 0.65 * (1 - Math.exp(-s / 20)));
    }, 200);
    return () => clearInterval(t);
  }, [phase]);
  return p;
}

export default function TakeoffLoader({ phase, kind, color, onDone, onHide }: {
  phase: TakeoffPhase; kind: AircraftKind; color: string;
  /** After the take-off (or straight away under Reduce motion). */
  onDone: () => void;
  /** Close the overlay; the flight still opens when it's ready. */
  onHide: () => void;
}) {
  const still = useStill();
  const solid = useSolid();
  const { width } = useWindowDimensions();
  const runway = Math.min(360, width - 64);
  const plane = 52;
  const progress = useProgress(phase);
  const roll = useRef(new Animated.Value(0)).current;
  const climb = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (still) { roll.setValue(progress); return; }
    Animated.timing(roll, { toValue: progress, duration: phase === 'done' ? 700 : 400, easing: phase === 'done' ? Easing.in(Easing.quad) : Easing.out(Easing.quad), useNativeDriver: false }).start();
  }, [progress, still, phase]);

  useEffect(() => {
    if (phase !== 'done') return;
    if (still) { const t = setTimeout(onDone, 400); return () => clearTimeout(t); }
    // Rotate, lift and climb away, then open the reveal.
    const t = setTimeout(() => Animated.timing(climb, { toValue: 1, duration: 1100, easing: Easing.in(Easing.cubic), useNativeDriver: native }).start(() => onDone()), 650);
    return () => clearTimeout(t);
  }, [phase, still]);

  const x = roll.interpolate({ inputRange: [0, 1], outputRange: [0, runway - plane] });
  const lit = roll.interpolate({ inputRange: [0, 1], outputRange: [plane / 2, runway] });
  const dark = scheme === 'dark';
  const pct = Math.round(progress * 100);

  const backdrop = solid
    ? <View style={{ position: 'absolute', inset: 0, backgroundColor: colors.bg }} />
    : Platform.OS === 'web'
      ? <View style={{ position: 'absolute', inset: 0, backgroundColor: dark ? 'rgba(11,16,32,0.55)' : 'rgba(255,255,255,0.55)', backdropFilter: 'blur(16px) saturate(160%)', WebkitBackdropFilter: 'blur(16px) saturate(160%)' } as never} />
      : <BlurView intensity={60} tint={dark ? 'dark' : 'light'} style={{ position: 'absolute', inset: 0 }} />;

  return (
    <View testID="takeoff-loader" style={{ position: 'absolute', inset: 0, zIndex: 50, alignItems: 'center', justifyContent: 'center' }}>
      {backdrop}
      <View accessible accessibilityRole="progressbar" accessibilityLabel={t(LABEL[phase])} accessibilityValue={{ min: 0, max: 100, now: pct }}
        style={{ width: runway, gap: space.lg, alignItems: 'center' }}>
        <View style={{ width: runway, height: plane + 28, justifyContent: 'center' }}>
          {/* The runway: asphalt, a lit stretch behind the aircraft, edge lights and centreline. */}
          <View style={{ position: 'absolute', left: 0, right: 0, height: 40, borderRadius: 10, backgroundColor: dark ? '#2A3147' : '#3B4252', overflow: 'hidden' }}>
            <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: lit, backgroundColor: colors.accent, opacity: 0.35 }} />
            <View style={{ position: 'absolute', left: 10, right: 10, top: 19, flexDirection: 'row', justifyContent: 'space-between' }}>
              {Array.from({ length: 11 }, (_, i) => <View key={i} style={{ width: (runway - 20) / 22, height: 2, backgroundColor: '#FFFFFF', opacity: 0.8 }} />)}
            </View>
            {[3, 35].map((top) => (
              <View key={top} style={{ position: 'absolute', left: 6, right: 6, top, flexDirection: 'row', justifyContent: 'space-between' }}>
                {Array.from({ length: 12 }, (_, i) => <View key={i} style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: '#FFE9A8' }} />)}
              </View>
            ))}
          </View>
          <Animated.View style={{
            position: 'absolute', left: 0, width: plane, height: plane,
            transform: [
              { translateX: x },
              { translateX: climb.interpolate({ inputRange: [0, 1], outputRange: [0, 120] }) },
              { translateY: climb.interpolate({ inputRange: [0, 1], outputRange: [0, -110] }) },
              { scale: climb.interpolate({ inputRange: [0, 1], outputRange: [1, 1.8] }) },
              { rotate: climb.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-14deg'] }) },
            ],
            opacity: climb.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] }),
          }}>
            <AircraftAvatar testID="takeoff-aircraft" kind={kind} color={color} size={plane} heading={90} />
          </Animated.View>
        </View>
        <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800' }}>{t(LABEL[phase])}</Text>
        {phase !== 'done' ? <Button testID="takeoff-hide" title={t('Hide')} kind="plain" icon="chevron-down" onPress={onHide} /> : null}
      </View>
    </View>
  );
}
