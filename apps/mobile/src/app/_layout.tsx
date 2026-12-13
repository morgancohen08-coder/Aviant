import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { SessionProvider, useSession } from '../lib/session';
import { Loading } from '../components/ui';
import { applyScheme, colors } from '../theme';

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
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  // Light or dark follows the phone. The palette is swapped in place and the
  // tree re-rendered from here, so every screen picks up the new colours.
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  applyScheme(scheme);
  return (
    <SessionProvider>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Gate key={scheme} />
    </SessionProvider>
  );
}
