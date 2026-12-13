import type { ExpoConfig } from 'expo/config';
import brand from './brand.json';

const config: ExpoConfig = {
  name: brand.name,
  slug: brand.slug,
  scheme: brand.scheme,
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    supportsTablet: true,
    // IOS_BUNDLE_ID lets a free Apple ID pick another ID if Xcode says this one is taken.
    bundleIdentifier: process.env.IOS_BUNDLE_ID || brand.bundleId,
    // Local test builds (npm run try:ios) talk to the game server on the Mac over
    // plain http on the Wi-Fi; store builds never set this.
    ...(process.env.LOCAL_TEST_BUILD === '1' ? { infoPlist: { NSAppTransportSecurity: { NSAllowsArbitraryLoads: true, NSAllowsLocalNetworking: true } } } : {}),
  },
  android: {
    package: brand.bundleId,
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  web: { favicon: './assets/favicon.png', output: 'single' },
  plugins: ['expo-router', 'expo-sqlite', '@maplibre/maplibre-react-native', 'expo-dev-client'],
  // Filled in by `npx eas-cli@latest init` once you log in to Expo (see apps/mobile/README.md).
  ...(process.env.EAS_PROJECT_ID ? { extra: { eas: { projectId: process.env.EAS_PROJECT_ID } } } : {}),
  ...(process.env.EXPO_OWNER ? { owner: process.env.EXPO_OWNER } : {}),
  experiments: { typedRoutes: true },
};

export default config;
