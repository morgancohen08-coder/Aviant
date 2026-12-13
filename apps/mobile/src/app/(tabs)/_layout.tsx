import { Tabs } from 'expo-router';
import { colors } from '../../brand';

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: colors.accent, headerTitleAlign: 'center', tabBarIcon: () => null, tabBarIconStyle: { display: 'none' }, tabBarLabelStyle: { fontSize: 13 } }}>
      <Tabs.Screen name="index" options={{ title: 'My map' }} />
      <Tabs.Screen name="flights" options={{ title: 'Flights' }} />
      <Tabs.Screen name="airports" options={{ title: 'Airports' }} />
      <Tabs.Screen name="boards" options={{ title: 'Boards' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
