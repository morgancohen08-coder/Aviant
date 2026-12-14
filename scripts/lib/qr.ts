/**
 * A QR code drawn in the terminal, for opening a link with the phone's camera.
 * Two modules per character (half blocks), black on an explicit white
 * background with a quiet zone, so it scans in light and dark terminals.
 */
import QRCode from 'qrcode';

export function qrRows(text: string): boolean[][] {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'L' });
  const n = modules.size, q = 2;
  return Array.from({ length: n + 2 * q }, (_, y) => Array.from({ length: n + 2 * q }, (_, x) => {
    const mx = x - q, my = y - q;
    return mx >= 0 && my >= 0 && mx < n && my < n && !!modules.get(my, mx);
  }));
}

export function terminalQr(text: string, indent = '    '): string {
  const rows = qrRows(text);
  const out: string[] = [];
  for (let y = 0; y < rows.length; y += 2) {
    let line = '';
    for (let x = 0; x < rows[y]!.length; x++) {
      const top = rows[y]![x]!, bottom = rows[y + 1]?.[x] ?? false;
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
    }
    out.push(`${indent}\x1b[30;47m${line}\x1b[0m`);
  }
  return out.join('\n');
}
