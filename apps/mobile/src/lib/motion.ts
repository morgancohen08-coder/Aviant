/**
 * Motion and material preferences, shared by every animation.
 * - Still: the app's Reduce motion switch, or the phone's own setting.
 * - Solid: the phone asks for reduced transparency (iOS), so glass and blur
 *   become plain opaque surfaces.
 * Springs are tuned to feel like iOS: quick, lightly damped, no wobble at rest.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { useSettings } from './settings';
import { t } from './i18n';

/** Slide (tab bubble, segmented pill). */
export const SPRING = { damping: 20, stiffness: 260, mass: 0.9, useNativeDriver: Platform.OS !== 'web' } as const;
/** Press feedback: a touch snappier. */
export const PRESS_SPRING = { damping: 18, stiffness: 420, mass: 0.6, useNativeDriver: Platform.OS !== 'web' } as const;

function useA11y(check: () => Promise<boolean>, event: 'reduceMotionChanged' | 'reduceTransparencyChanged') {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    check().then((v) => { if (live) setOn(v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener(event, (v: boolean) => setOn(v));
    return () => { live = false; sub?.remove?.(); };
  }, [check, event]);
  return on;
}

const motionCheck = () => AccessibilityInfo.isReduceMotionEnabled();
const transparencyCheck = () => (Platform.OS === 'ios' ? AccessibilityInfo.isReduceTransparencyEnabled() : Promise.resolve(false));

/** True when animations should jump straight to their end. */
export function useStill() {
  const system = useA11y(motionCheck, 'reduceMotionChanged');
  return useSettings().reduceMotion || system;
}

/** True when glass and blur should be replaced by solid surfaces. */
export function useSolid() {
  return useA11y(transparencyCheck, 'reduceTransparencyChanged');
}
