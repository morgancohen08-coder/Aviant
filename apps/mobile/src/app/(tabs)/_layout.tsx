import type { ComponentProps } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Tabs } from 'expo-router';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import GlassTabBar, { barSpace } from '../../components/GlassTabBar';
import MessagesButton from '../../components/MessagesButton';
import { useStill } from '../../lib/motion';
import { Pressable } from 'react-native';
import { syncHomeSpot } from '../../lib/daylight';
import { takeReturnTab } from '../../lib/returnTab';
import { colors } from '../../theme';

// Filled icon for the tab you're on, outline for the rest (as iOS does).
const icon = (name: ComponentProps<typeof Ionicons>['name']) =>
  ({ color, size, focused }: { color: unknown; size: number; focused?: boolean }) => <Ionicons name={(focused ? name : `${name}-outline`) as typeof name} color={String(color)} size={size} />;

// Pages opened from the map's menu get a way back to the map.
const backToMap = () => (
  <Pressable testID="back-to-map" accessibilityRole="button" accessibilityLabel="Back to My map" hitSlop={12} onPress={() => router.navigate('/')} style={{ paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center' }}>
    <Ionicons name="chevron-back" size={24} color={colors.accent} />
  </Pressable>
);

export default function TabsLayout() {
  const still = useStill();
  const insets = useSafeAreaInsets();
  // A floating glass bar on every screen size. Screens leave room under their
  // content for it, except the map, which runs underneath so the glass has something to show.
  const room = barSpace(insets.bottom);
  // Where home is, for the Auto light/dark switch at sunrise and sunset.
  useEffect(() => { syncHomeSpot(); }, []);
  // After a theme change re-renders the app, open on the tab that changed it (Settings).
  useEffect(() => { const t = takeReturnTab(); if (t) router.navigate(`/${t}` as never); }, []);
  return (
    <Tabs tabBar={(p) => <GlassTabBar {...p} />} screenOptions={{
      animation: still ? 'none' : 'shift',
      tabBarActiveTintColor: colors.accent,
      tabBarInactiveTintColor: colors.muted,
      headerTitleAlign: 'center',
      headerStyle: { backgroundColor: colors.card },
      headerTitleStyle: { color: colors.text, fontWeight: '800' },
      headerShadowVisible: false,
      sceneStyle: { backgroundColor: colors.bg, paddingBottom: room },
    }}>
      <Tabs.Screen name="index" options={{ title: 'My map', tabBarIcon: icon('map'), sceneStyle: { backgroundColor: colors.bg, paddingBottom: 0 } }} />
      <Tabs.Screen name="flights" options={{ title: 'Flights', tabBarIcon: icon('airplane') }} />
      <Tabs.Screen name="feed" options={{ title: 'Feed', tabBarIcon: icon('images'), headerLeft: () => <MessagesButton />, headerRight: () => (
        <Pressable testID="new-post" accessibilityRole="button" accessibilityLabel="New post" hitSlop={12} onPress={() => router.push('/post/new')} style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
          <Ionicons name="add-circle-outline" size={26} color={colors.accent} />
        </Pressable>
      ) }} />
      <Tabs.Screen name="boards" options={{ title: 'Leaderboards', tabBarLabel: 'Leaders', tabBarIcon: icon('podium') }} />
      {/* Challenges and Shop open from the menu button on My map, so the bar keeps the everyday tabs. */}
      <Tabs.Screen name="challenges" options={{ title: 'Challenges', href: null, headerLeft: backToMap }} />
      <Tabs.Screen name="shop" options={{ title: 'Shop', href: null, headerLeft: backToMap }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-circle'), headerRight: () => (
        <Pressable testID="open-settings" accessibilityRole="button" accessibilityLabel="Settings" hitSlop={12} onPress={() => router.push('/settings')} style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
          <Ionicons name="settings-outline" size={23} color={colors.accent} />
        </Pressable>
      ) }} />
    </Tabs>
  );
}
