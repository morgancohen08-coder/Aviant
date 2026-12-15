/**
 * Push notifications on this device (new messages and follow requests).
 *
 * The website installed with Add to Home Screen uses push.web.ts (Web Push).
 * This native version does nothing yet, so the store app shows no prompt and no
 * switch. When the store app gets push, implement these same functions here with
 * expo-notifications: ask permission, get the Expo push token and call
 * register_push_device('expo', token). The server already keeps 'expo' devices
 * beside 'web' ones; it needs only an Expo sender in packages/server/src/push.ts.
 */

/** unsupported: no push here · install-first: works once added to the Home Screen · off · denied · on */
export type PushState = 'unsupported' | 'install-first' | 'off' | 'denied' | 'on';

export async function pushState(): Promise<PushState> { return 'unsupported'; }
/** Asks permission and registers this device. Call from a tap. */
export async function enablePush(): Promise<PushState> { return 'unsupported'; }
export async function disablePush(): Promise<void> { /* nothing registered */ }
/** On every app open: keep this device's registration current and route notification taps. */
export function useSyncPush(): void { /* nothing to sync */ }
/** The unread count on the app icon. */
export function showBadge(_count: number): void { /* not yet on native */ }
/** Whether the pilot closed the prompt card on this device. */
export function promptDismissed(): boolean { return true; }
export function dismissPrompt(): void { /* no prompt on native yet */ }
