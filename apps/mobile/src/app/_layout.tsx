import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { SessionProvider, useSession } from '../lib/session';
import { Loading } from '../components/ui';
import { applyScheme, colors } from '../theme';
import { useSettings } from '../lib/settings';

function Gate() {
  const { session, loading, onboarded } = useSession();
  if (loading || (session && onboarded === null)) return <Loading />;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Protected guard={!!session && !onboarded}>
        <Stack.Screen name="welcome" />
      </Stack.Protected>
      <Stack.Protected guard={!!session && !!onboarded}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="flight/[id]" />
        <Stack.Screen name="review" />
        <Stack.Screen name="import" />
        <Stack.Screen name="emblem" options={{ presentation: 'modal' }} />
        <Stack.Screen name="get-flights-in" />
        <Stack.Screen name="airports" />
        <Stack.Screen name="pilots" />
        <Stack.Screen name="pilot/[seed]" />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  // Light or dark follows the phone unless Settings picks one; the colour theme
  // comes from Settings. The palette is swapped in place and the tree
  // re-rendered from here, so every screen picks up the new colours.
  const settings = useSettings();
  const system = useColorScheme() === 'dark' ? 'dark' : 'light';
  const scheme = settings.appearance === 'system' ? system : settings.appearance;
  applyScheme(scheme, settings.theme);
  return (
    <SessionProvider>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Gate key={`${scheme}-${settings.theme}`} />
    </SessionProvider>
  );
}
