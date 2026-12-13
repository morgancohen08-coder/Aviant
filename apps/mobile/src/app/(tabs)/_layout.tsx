import type { ComponentProps } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Tabs } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useWide } from '../../components/ui';
import { takeReturnTab } from '../../lib/returnTab';
import { colors } from '../../theme';

const icon = (name: ComponentProps<typeof Ionicons>['name']) =>
  ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={String(color)} size={size} />;

export default function TabsLayout() {
  // iPad and wide windows: navigation down the side, like a sidebar; phones: tabs along the bottom.
  const wide = useWide();
  // After a theme change re-renders the app, open on the tab that changed it (Settings).
  useEffect(() => { const t = takeReturnTab(); if (t) router.navigate(`/${t}` as never); }, []);
  return (
    <Tabs screenOptions={{
      tabBarPosition: wide ? 'left' : 'bottom',
      tabBarActiveTintColor: colors.accent,
      tabBarInactiveTintColor: colors.muted,
      tabBarActiveBackgroundColor: wide ? colors.accentSoft : undefined,
      tabBarStyle: { backgroundColor: colors.card, borderColor: colors.line, ...(wide ? { minWidth: 96 } : Platform.OS === 'web' ? { height: 76, paddingTop: 8, paddingBottom: 14 } : {}) },
      tabBarLabelStyle: { fontSize: 11, fontWeight: '700', lineHeight: 15 },
      headerTitleAlign: 'center',
      headerStyle: { backgroundColor: colors.card },
      headerTitleStyle: { color: colors.text, fontWeight: '800' },
      headerShadowVisible: false,
      sceneStyle: { backgroundColor: colors.bg },
    }}>
      <Tabs.Screen name="index" options={{ title: 'My map', tabBarIcon: icon('map') }} />
      <Tabs.Screen name="flights" options={{ title: 'Flights', tabBarIcon: icon('airplane') }} />
      <Tabs.Screen name="airports" options={{ title: 'Airports', tabBarIcon: icon('ribbon') }} />
      <Tabs.Screen name="boards" options={{ title: 'Leaderboards', tabBarLabel: 'Leaders', tabBarIcon: icon('podium') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-circle') }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: icon('settings') }} />
    </Tabs>
  );
}
