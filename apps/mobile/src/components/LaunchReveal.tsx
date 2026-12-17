/**
 * The opening: Aviant's mark on a plain screen while the app loads, then the
 * arrow (the inverted V) climbs out of frame and the view zooms into the hex
 * under it, which opens up to show the app inside.
 *
 * The cover is six big solid half-planes around a hex hole, scaled from the hex's
 * centre, so the hole's edges stay sharp at any size on every platform (no SVG is
 * scaled up). The mark sits where the web launch screen and index.html's static
 * splash draw it (32 % of the short side, centred), so the hand-over doesn't jump.
 * Reduce motion (the app's switch or the phone's): a short fade instead.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Defs, LinearGradient, Polygon, Polyline, Stop, Svg } from 'react-native-svg';
import { colors, scheme } from '../theme';
import { getSettings } from '../lib/settings';

const native = Platform.OS !== 'web';
/** Shortest time the mark shows once React is up (the static splash already covered the download). */
const HOLD_MS = 160;
const ARROW_MS = 460;
const ZOOM_DELAY_MS = 140;
const ZOOM_MS = 560;
const STILL_FADE_MS = 180;
/** Rim width at the start; it grows with the zoom, like flying through the cell's frame. */
const RIM = 1.5;

// The mark's geometry, in the 1024 box the icons are drawn in (scripts/make-icons.mjs).
const CELL = { x: 512, y: 655, r: 88 };
const hexPoints = (cx: number, cy: number, r: number) => Array.from({ length: 6 }, (_, i) => {
  const a = (Math.PI / 180) * (60 * i - 90);
  return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
}).join(' ');

function tones() {
  return scheme === 'dark' ? { top: '#7FA6FF', bottom: '#3D6FFF', cell: '#2E4A99' } : { top: '#0F46E0', bottom: '#4F86FF', cell: '#9DBBFF' };
}

/** Exponential zoom: equal steps of progress feel like equal steps forward. */
function zoomCurve(max: number) {
  const inputRange = Array.from({ length: 13 }, (_, i) => i / 12);
  return { inputRange, outputRange: inputRange.map((p) => Math.pow(max, p)) };
}

/**
 * Wraps the app. `ready` turns true once the first real screen can render; the
 * cover stays until then and plays the reveal once.
 */
export default function LaunchReveal({ ready, children }: { ready: boolean; children: ReactNode }) {
  const { width: W, height: H } = useWindowDimensions();
  const [phase, setPhase] = useState<'cover' | 'opening' | 'done'>('cover');
  const [reduced, setReduced] = useState(false);
  const arrow = useRef(new Animated.Value(0)).current;
  const zoom = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const still = useRef<Promise<boolean>>(null);
  if (!still.current) still.current = AccessibilityInfo.isReduceMotionEnabled().catch(() => false);

  // index.html draws the same mark before the script loads; this cover takes over now.
  useEffect(() => {
    if (Platform.OS === 'web') globalThis.document?.getElementById('launch')?.remove();
  }, []);

  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    setTimeout(async () => {
      const reduce = getSettings().reduceMotion || (await still.current!);
      if (!live.current) return;
      setReduced(reduce);
      setPhase('opening');
      const end = () => { if (live.current) setPhase('done'); };
      if (reduce) {
        Animated.timing(fade, { toValue: 0, duration: STILL_FADE_MS, useNativeDriver: native }).start(end);
        return;
      }
      Animated.parallel([
        // A small crouch, then the arrow climbs out of frame.
        Animated.sequence([
          Animated.timing(arrow, { toValue: -0.06, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: native }),
          Animated.timing(arrow, { toValue: 1, duration: ARROW_MS - 90, easing: Easing.in(Easing.cubic), useNativeDriver: native }),
        ]),
        Animated.sequence([
          Animated.delay(ZOOM_DELAY_MS),
          Animated.timing(zoom, { toValue: 1, duration: ZOOM_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
        ]),
      ]).start(end);
    }, HOLD_MS);
  }, [ready, arrow, zoom, fade]);

  // Mark box, as on the launch screen: 32 % of the short side, centred.
  const s = Math.min(W, H) * 0.32;
  const k = s / 1024;
  const cx = W / 2 + (CELL.x - 512) * k;
  const cy = H / 2 + (CELL.y - 512) * k;
  const R = CELL.r * k;
  const apothem = R * Math.cos(Math.PI / 6);
  const far = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy));
  const L = Math.ceil(far * 2.2);
  const maxScale = (far / apothem) * 1.08;
  const t = tones();

  const scale = zoom.interpolate(zoomCurve(maxScale));
  const cellOpacity = zoom.interpolate({ inputRange: [0, 0.18], outputRange: [1, 0], extrapolate: 'clamp' });
  const appScale = zoom.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });
  const arrowY = arrow.interpolate({ inputRange: [-0.06, 0, 1], outputRange: [s * 0.05, 0, -(H / 2 + s)] });
  const arrowStretch = arrow.interpolate({ inputRange: [-0.06, 0, 1], outputRange: [0.94, 1, 1.25], extrapolate: 'clamp' });

  const opening = phase === 'opening';
  const done = phase === 'done';
  return (
    <View style={styles.fill}>
      {/* The app: grows from a little behind the hex to full size, then left untransformed. */}
      <Animated.View style={[styles.fill, !done && !reduced && { transform: [{ scale: phase === 'cover' ? 0.9 : appScale }] }]}>
        {children}
      </Animated.View>
      {!done && (
        <Animated.View
          pointerEvents={opening ? 'none' : 'auto'}
          style={[StyleSheet.absoluteFill, { opacity: fade }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
        >
          {/* Six half-planes leave a hex hole at the mark's cell. */}
          <Animated.View style={{ position: 'absolute', left: cx, top: cy, width: 0, height: 0, transform: [{ scale }] }}>
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <View
                key={deg}
                style={{
                  position: 'absolute', left: -L / 2, top: -L / 2, width: L, height: L, backgroundColor: colors.bg,
                  transform: [{ rotate: `${deg}deg` }, { translateX: apothem + L / 2 - 0.5 }],
                }}
              />
            ))}
            {/* A rim in the cell's colour along the hole keeps its edge visible over white screens. */}
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <View
                key={`rim${deg}`}
                style={{
                  position: 'absolute', left: -RIM / 2, top: -R / 2, width: RIM, height: R, backgroundColor: t.cell,
                  transform: [{ rotate: `${deg}deg` }, { translateX: apothem - RIM / 2 }],
                }}
              />
            ))}
          </Animated.View>
          <Animated.View style={{ position: 'absolute', left: (W - s) / 2, top: (H - s) / 2, width: s, height: s, opacity: cellOpacity }}>
            <Svg width={s} height={s} viewBox="0 0 1024 1024">
              <Polygon points={hexPoints(CELL.x, CELL.y, CELL.r)} fill={t.cell} />
            </Svg>
          </Animated.View>
          <Animated.View style={{ position: 'absolute', left: (W - s) / 2, top: (H - s) / 2, width: s, height: s, transform: [{ translateY: arrowY }, { scaleY: arrowStretch }] }}>
            <Svg width={s} height={s} viewBox="0 0 1024 1024" accessibilityLabel="Aviant">
              <Defs>
                <LinearGradient id="launch-v" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={t.top} /><Stop offset="1" stopColor={t.bottom} />
                </LinearGradient>
              </Defs>
              <Polyline points="250,800 512,262 774,800" fill="none" stroke="url(#launch-v)" strokeWidth={148} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </Animated.View>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
