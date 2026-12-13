import type { ComponentProps } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { Platform } from 'react-native';
import { useWide } from '../../components/ui';
import { colors } from '../../theme';

const icon = (name: ComponentProps<typeof Ionicons>['name']) =>
  ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={String(color)} size={size} />;

export default function TabsLayout() {
  // iPad and wide windows: navigation down the side, like a sidebar; phones: tabs along the bottom.
  const wide = useWide();
  return (
    <Tabs screenOptions={{
      tabBarPosition: wide ? 'left' : 'bottom',
      tabBarActiveTintColor: colors.accent,
      tabBarInactiveTintColor: colors.muted,
      tabBarActiveBackgroundColor: wide ? colors.accentSoft : undefined,
      tabBarStyle: { backgroundColor: colors.card, borderColor: colors.line, ...(wide ? { minWidth: 96 } : Platform.OS === 'web' ? { height: 64, paddingTop: 6, paddingBottom: 8 } : {}) },
      tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
      headerTitleAlign: 'center',
      headerStyle: { backgroundColor: colors.card },
      headerTitleStyle: { color: colors.text, fontWeight: '800' },
      headerShadowVisible: false,
      sceneStyle: { backgroundColor: colors.bg },
    }}>
      <Tabs.Screen name="index" options={{ title: 'My map', tabBarIcon: icon('map') }} />
      <Tabs.Screen name="flights" options={{ title: 'Flights', tabBarIcon: icon('airplane') }} />
      <Tabs.Screen name="airports" options={{ title: 'Airports', tabBarIcon: icon('ribbon') }} />
      <Tabs.Screen name="boards" options={{ title: 'Boards', tabBarIcon: icon('trophy') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-circle') }} />
    </Tabs>
  );
}
