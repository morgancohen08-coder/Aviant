/**
 * Short numbers for small boxes (stat tiles, podiums, board rows), so a big
 * month never spills out of its box on a phone: 7, 12.5, 1,234, 12.3k, 1.2M.
 * Below 1,000 one decimal at most (hex-days are fractional); 1,000 to 9,999
 * whole numbers with a comma; then k and M with at most three significant digits.
 */
export function compactNumber(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '0';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  const trim = (x: number, digits: number) => {
    const s = x.toFixed(digits);
    return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
  };
  if (a < 1000) {
    const r = Math.round(a * 10) / 10;
    if (r < 1000) return sign + trim(r, 1);
  }
  if (a < 9999.5) return sign + Math.round(a).toLocaleString('en-US');
  // 999.5k would round to "1000k": move up to M first (and M to B).
  const size = a >= 999_500_000 ? 1e9 : a >= 999_500 ? 1e6 : 1e3;
  const suffix = size === 1e9 ? 'B' : size === 1e6 ? 'M' : 'k';
  const v = a / size;
  return sign + trim(v, v < 99.95 ? 1 : 0) + suffix;
}
