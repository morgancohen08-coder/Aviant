/**
 * Browser: turn the card's SVG into a 1080×1920 PNG. Where the browser can
 * share files (phones), open the share sheet; otherwise download the image.
 */
import type { RefObject } from 'react';
import { t } from './i18n';

export async function renderStoryPng(svg: SVGSVGElement): Promise<Blob> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('width', '1080');
  clone.setAttribute('height', '1920');
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const xml = new XMLSerializer().serializeToString(clone);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 1080; canvas.height = 1920;
  canvas.getContext('2d')!.drawImage(img, 0, 0, 1080, 1920);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t('Could not make the image')))), 'image/png'));
}

export async function shareStory(ref: RefObject<unknown>, fileName: string): Promise<'shared' | 'downloaded' | 'unavailable'> {
  const host = ref.current as HTMLElement | null;
  const svg = host?.querySelector('svg');
  if (!svg) return 'unavailable';
  const blob = await renderStoryPng(svg);
  const file = new File([blob], fileName, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file] }); return 'shared'; } catch { /* cancelled: fall through to download */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return 'downloaded';
}
