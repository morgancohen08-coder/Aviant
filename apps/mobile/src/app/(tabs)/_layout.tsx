import type { ComponentProps } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Tabs } from 'expo-router';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import GlassTabBar, { barSpace } from '../../components/GlassTabBar';
import { useStill } from '../../lib/motion';
import { useGiftReady } from '../../lib/gift';
import { useWide } from '../../components/ui';
import { takeReturnTab } from '../../lib/returnTab';
import { colors } from '../../theme';

// Filled icon for the tab you're on, outline for the rest (as iOS does).
const icon = (name: ComponentProps<typeof Ionicons>['name']) =>
  ({ color, size, focused }: { color: unknown; size: number; focused?: boolean }) => <Ionicons name={(focused ? name : `${name}-outline`) as typeof name} color={String(color)} size={size} />;

export default function TabsLayout() {
  // iPad and wide windows: navigation down the side, like a sidebar; phones: tabs along the bottom.
  const wide = useWide();
  const still = useStill();
  const giftReady = useGiftReady();
  const insets = useSafeAreaInsets();
  // Phones: a floating glass bar. Screens leave room under their content for
  // it, except the map, which runs underneath so the glass has something to show.
  const room = wide ? 0 : barSpace(insets.bottom);
  // After a theme change re-renders the app, open on the tab that changed it (Settings).
  useEffect(() => { const t = takeReturnTab(); if (t) router.navigate(`/${t}` as never); }, []);
  return (
    <Tabs tabBar={(p) => <GlassTabBar {...p} />} screenOptions={{
      animation: still ? 'none' : 'shift',
      tabBarPosition: wide ? 'left' : 'bottom',
      tabBarActiveTintColor: colors.accent,
      tabBarInactiveTintColor: colors.muted,
      tabBarActiveBackgroundColor: wide ? colors.accentSoft : undefined,
      tabBarStyle: { backgroundColor: colors.card, borderColor: colors.line, minWidth: 96 },
      tabBarLabelStyle: { fontSize: 11, fontWeight: '700', lineHeight: 15 },
      headerTitleAlign: 'center',
      headerStyle: { backgroundColor: colors.card },
      headerTitleStyle: { color: colors.text, fontWeight: '800' },
      headerShadowVisible: false,
      sceneStyle: { backgroundColor: colors.bg, paddingBottom: room },
    }}>
      <Tabs.Screen name="index" options={{ title: 'My map', tabBarIcon: icon('map'), sceneStyle: { backgroundColor: colors.bg, paddingBottom: 0 } }} />
      <Tabs.Screen name="flights" options={{ title: 'Flights', tabBarIcon: icon('airplane') }} />
      <Tabs.Screen name="boards" options={{ title: 'Leaderboards', tabBarLabel: 'Leaders', tabBarIcon: icon('podium') }} />
      <Tabs.Screen name="challenges" options={{ title: 'Challenges', tabBarIcon: icon('trophy'), tabBarBadge: giftReady ? '' : undefined, tabBarAccessibilityLabel: giftReady ? 'Challenges, gift box ready' : undefined }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-circle') }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: icon('settings') }} />
    </Tabs>
  );
}
