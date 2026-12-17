/**
 * Phones: capture the story card view as a 1080×1920 PNG and open the share
 * sheet, where the pilot picks Instagram (Stories), Messages and so on.
 * Instagram's direct "share to Stories" link needs a Meta app ID, which we
 * don't have yet; the share sheet works without one.
 */
import * as Sharing from 'expo-sharing';
import type { RefObject } from 'react';
import { captureRef } from 'react-native-view-shot';
import { t } from './i18n';

export async function shareStory(ref: RefObject<unknown>, _fileName: string): Promise<'shared' | 'downloaded' | 'unavailable'> {
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  const uri = await captureRef(ref as never, { format: 'png', width: 1080, height: 1920, result: 'tmpfile' });
  await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('Share your card') });
  return 'shared';
}
