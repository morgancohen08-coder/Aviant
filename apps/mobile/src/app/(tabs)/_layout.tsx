import type { ComponentProps } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Tabs } from 'expo-router';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import GlassTabBar, { barSpace } from '../../components/GlassTabBar';
import MessagesButton from '../../components/MessagesButton';
import NotificationBell from '../../components/NotificationBell';
import { useBellCount, useBellPolling } from '../../lib/notifications';
import { useSyncPush } from '../../lib/push';
import { useStill } from '../../lib/motion';
import { Pressable, View } from 'react-native';
import { syncHomeSpot } from '../../lib/daylight';
import { takeReturnTab } from '../../lib/returnTab';
import { colors } from '../../theme';
import { t } from '../../lib/i18n';

// Filled icon for the tab you're on, outline for the rest (as iOS does).
const icon = (name: ComponentProps<typeof Ionicons>['name']) =>
  ({ color, size, focused }: { color: unknown; size: number; focused?: boolean }) => <Ionicons name={(focused ? name : `${name}-outline`) as typeof name} color={String(color)} size={size} />;

export default function TabsLayout() {
  const still = useStill();
  const insets = useSafeAreaInsets();
  // A floating glass bar on every screen size. Screens leave room under their
  // content for it, except the map, which runs underneath so the glass has something to show.
  const room = barSpace(insets.bottom);
  // The bell's count, kept fresh while the app is open; the Feed tab gets a dot too.
  useBellPolling();
  // Push notifications on this device: keep its registration current and route taps.
  useSyncPush();
  const bell = useBellCount();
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
      <Tabs.Screen name="index" options={{ title: t('My map'), headerShown: false, tabBarIcon: icon('map'), sceneStyle: { backgroundColor: colors.bg, paddingBottom: 0 } }} />
      <Tabs.Screen name="flights" options={{ title: t('Flights'), tabBarIcon: icon('airplane') }} />
      <Tabs.Screen name="feed" options={{ title: t('Feed'), tabBarIcon: icon('images'), tabBarBadge: bell ? bell : undefined, headerLeft: () => <MessagesButton />, headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 6 }}>
          <NotificationBell />
          <Pressable testID="new-post" accessibilityRole="button" accessibilityLabel={t('New post')} hitSlop={8} onPress={() => router.push('/post/new')} style={{ paddingHorizontal: 10, paddingVertical: 10 }}>
            <Ionicons name="add-circle-outline" size={26} color={colors.accent} />
          </Pressable>
        </View>
      ) }} />
      <Tabs.Screen name="boards" options={{ title: t('Leaderboards'), tabBarLabel: t('Leaders'), tabBarIcon: icon('podium') }} />
      <Tabs.Screen name="profile" options={{ title: t('Profile'), tabBarIcon: icon('person-circle'), headerLeft: () => <View style={{ paddingLeft: 6 }}><NotificationBell testID="profile-notifications" /></View>, headerRight: () => (
        <Pressable testID="open-settings" accessibilityRole="button" accessibilityLabel={t('Settings')} hitSlop={12} onPress={() => router.push('/settings')} style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
          <Ionicons name="settings-outline" size={23} color={colors.accent} />
        </Pressable>
      ) }} />
    </Tabs>
  );
}
