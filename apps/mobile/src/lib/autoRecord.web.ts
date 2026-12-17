/** Web: a page can't record in the background, so auto-record is store-app only and Settings hides it. */
import { useSyncExternalStore } from 'react';
import type { AircraftClass } from '@airspace/core';

export type AutoRecordState = 'unsupported' | 'off' | 'denied' | 'on';
export interface AutoRecordPrefs { enabled: boolean; registration: string; cls: AircraftClass }
const PREFS: AutoRecordPrefs = { enabled: false, registration: '', cls: 'trainer' };

export function useAutoRecordPrefs(): AutoRecordPrefs { return useSyncExternalStore(() => () => {}, () => PREFS, () => PREFS); }
export function setAutoRecordAircraft(_registration: string, _cls: AircraftClass): void { /* not on web */ }
export async function uploadPending(): Promise<number> { return 0; }
export async function autoRecordState(): Promise<AutoRecordState> { return 'unsupported'; }
export async function enableAutoRecord(): Promise<AutoRecordState> { return 'unsupported'; }
export async function disableAutoRecord(_discardPending = false): Promise<void> { /* nothing running */ }
export function useAutoRecordSync(): void { /* nothing to sync */ }
