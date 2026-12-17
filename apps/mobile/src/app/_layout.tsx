import type { ReactNode } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { SessionProvider, useSession } from '../lib/session';
import { Loading } from '../components/ui';
import { applyScheme, colors } from '../theme';
import { useSunScheme } from '../lib/daylight';
import { useSettings } from '../lib/settings';
import { applyLanguage, resolveLanguage } from '../lib/i18n';
import { restoreIcon } from '../lib/appIcon';
import LaunchReveal from '../components/LaunchReveal';

// The website's Home Screen icon colour picked on an earlier visit (no-op on phones).
restoreIcon();

function Gate() {
  const { session, loading, onboarded, recovering, needsCode } = useSession();
  if (loading || (session && (needsCode === null || (!needsCode && onboarded === null)))) return <Loading />;
  const signedIn = !!session && !needsCode && !recovering;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Protected guard={!!session && !!needsCode}>
        <Stack.Screen name="two-step" />
      </Stack.Protected>
      <Stack.Protected guard={!!session && !needsCode && recovering}>
        <Stack.Screen name="reset-password" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !onboarded}>
        <Stack.Screen name="welcome" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !!onboarded}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="flight/[id]" />
        <Stack.Screen name="rejected/[id]" />
        <Stack.Screen name="review" />
        <Stack.Screen name="admin" />
        <Stack.Screen name="import" />
        <Stack.Screen name="emblem" options={{ presentation: 'modal' }} />
        <Stack.Screen name="get-flights-in" />
        <Stack.Screen name="my-hexes" />
        {/* Opened from the map's menu: a page over the blurred screen behind it; tap the blur to go back. */}
        {(['challenges', 'shop', 'airports', 'pilots', 'info'] as const).map((name) => (
          <Stack.Screen key={name} name={name} options={SHEET} />
        ))}
        <Stack.Screen name="pilot/[seed]" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="post/new" />
        <Stack.Screen name="post/[id]" />
        <Stack.Screen name="followers" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="messages/index" />
        <Stack.Screen name="messages/[id]" />
        <Stack.Screen name="messages/new" />
        <Stack.Screen name="messages/info/[id]" />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

/** The opening animation plays once the session (and, signed in, the onboarding check) is known. */
function Opening({ children }: { children: ReactNode }) {
  const { session, loading, onboarded, needsCode } = useSession();
  return <LaunchReveal ready={!loading && !(session && (needsCode === null || (!needsCode && onboarded === null)))}>{children}</LaunchReveal>;
}

// No stack animation: the Sheet itself fades and slides its card in.
const SHEET = { presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } } as const;

export default function RootLayout() {
  // Auto: light while the sun is up at the home airport, dark after dark
  // (the phone's own setting when no home airport is set). Light or Dark in
  // Settings pins it. The palette is swapped in place and the tree re-rendered
  // from here, so every screen picks up the new colours.
  const settings = useSettings();
  const system = useColorScheme() === 'dark' ? 'dark' : 'light';
  const sun = useSunScheme();
  const scheme = settings.appearance === 'system' ? sun ?? system : settings.appearance;
  applyScheme(scheme, 'sky');
  // The language works the same way: picked in Settings, Auto follows the phone.
  const lang = resolveLanguage(settings.language);
  applyLanguage(lang);
  return (
    <SessionProvider>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Opening><Gate key={`${scheme}-${lang}`} /></Opening>
    </SessionProvider>
  );
}
