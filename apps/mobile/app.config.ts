import type { ExpoConfig } from 'expo/config';
import brand from './brand.json';
import appIcons from './app-icons.json';

// Track files other apps can hand to Aviant (ForeFlight's Send To > Open KML in…,
// Files, Mail, Garmin Pilot and others).
const TRACK_MIME = ['application/gpx+xml', 'application/vnd.google-earth.kml+xml', 'application/xml', 'text/xml', 'application/octet-stream'];
// The iOS share extension needs an App Group, which a free Apple ID can't
// create; local test builds (npm run try:ios) use "Open in…" only.
const localTest = process.env.LOCAL_TEST_BUILD === '1';

const config: ExpoConfig = {
  name: brand.name,
  slug: brand.slug,
  scheme: brand.scheme,
  version: '0.1.0',
  // Phones and iPads in any orientation (iPad multitasking needs all four).
  orientation: 'default',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  ios: {
    // Light, dark and tinted home-screen icons (iOS 18+), drawn by scripts/make-icons.mjs.
    icon: { light: './assets/icon.png', dark: './assets/ios-dark.png', tinted: './assets/ios-tinted.png' },
    supportsTablet: true,
    // IOS_BUNDLE_ID lets a free Apple ID pick another ID if Xcode says this one is taken.
    bundleIdentifier: process.env.IOS_BUNDLE_ID || brand.bundleId,
    infoPlist: {
      // Appear in "Open in…" / "Copy to Aviant" for GPX and KML files.
      CFBundleDocumentTypes: [{
        CFBundleTypeName: 'GPS track',
        CFBundleTypeRole: 'Viewer',
        LSHandlerRank: 'Alternate',
        LSItemContentTypes: ['com.topografix.gpx', 'com.google.earth.kml'],
      }],
      UTImportedTypeDeclarations: [
        { UTTypeIdentifier: 'com.topografix.gpx', UTTypeDescription: 'GPS Exchange Format', UTTypeConformsTo: ['public.xml'],
          UTTypeTagSpecification: { 'public.filename-extension': ['gpx'], 'public.mime-type': ['application/gpx+xml'] } },
        { UTTypeIdentifier: 'com.google.earth.kml', UTTypeDescription: 'Keyhole Markup Language', UTTypeConformsTo: ['public.xml'],
          UTTypeTagSpecification: { 'public.filename-extension': ['kml'], 'public.mime-type': ['application/vnd.google-earth.kml+xml'] } },
      ],
      // Opened files are copied into the app; we never edit them in place.
      LSSupportsOpeningDocumentsInPlace: false,
      ITSAppUsesNonExemptEncryption: false,
      // Local test builds (npm run try:ios) talk to the game server on the Mac over
      // plain http on the Wi-Fi; store builds never set this.
      ...(localTest ? { NSAppTransportSecurity: { NSAllowsArbitraryLoads: true, NSAllowsLocalNetworking: true } } : {}),
    },
  },
  android: {
    package: brand.bundleId,
    adaptiveIcon: {
      backgroundColor: '#FFFFFF',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // "Open with Aviant" for track files.
    intentFilters: [{
      action: 'VIEW',
      category: ['DEFAULT', 'BROWSABLE'],
      data: TRACK_MIME.map((mimeType) => ({ scheme: 'content', mimeType })),
    }],
  },
  web: { favicon: './assets/favicon.png', output: 'single' },
  plugins: [
    'expo-router', 'expo-sqlite', '@maplibre/maplibre-react-native', 'expo-dev-client',
    // Home-screen icon colours the pilot can pick in Settings (the first is the default icon).
    ['expo-alternate-app-icons', appIcons.slice(1).map((i) => ({
      name: `Icon${i.id[0]!.toUpperCase()}${i.id.slice(1)}`,
      ios: `./assets/app-icons/${i.id}.png`,
      android: { foregroundImage: `./assets/app-icons/${i.id}-foreground.png`, backgroundColor: i.bg },
    }))],
    // Photos for flight posts: picked from the library only (no camera, no video).
    ['expo-image-picker', { photosPermission: 'Aviant uses the photos you pick to add them to your flight posts.', cameraPermission: false, microphonePermission: false }],
    // Auto-record (Settings › Record flights, off by default): "Always" location so
    // flights record in the background. Android needs a foreground service for that.
    ['expo-location', {
      locationWhenInUsePermission: 'Aviant uses your location to record your flights when you turn on Record my flights automatically.',
      locationAlwaysAndWhenInUsePermission: 'Aviant records your flights in the background, from before take-off to after landing, and uploads only the flights. Drives and other trips are deleted on your phone.',
      isIosBackgroundLocationEnabled: true,
      isAndroidBackgroundLocationEnabled: true,
      isAndroidForegroundServiceEnabled: true,
    }],
    // Share sheet: "Aviant" as a target for one track file.
    ['expo-sharing', {
      ios: { enabled: !localTest, activationRule: { supportsFileWithMaxCount: 1 } },
      android: { enabled: true, singleShareMimeTypes: TRACK_MIME },
    }],
  ],
  // Filled in by `npx eas-cli@latest init` once you log in to Expo (see apps/mobile/README.md).
  ...(process.env.EAS_PROJECT_ID ? { extra: { eas: { projectId: process.env.EAS_PROJECT_ID } } } : {}),
  ...(process.env.EXPO_OWNER ? { owner: process.env.EXPO_OWNER } : {}),
  experiments: { typedRoutes: true },
};

export default config;
