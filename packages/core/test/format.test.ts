import { describe, expect, it } from 'vitest';
import { compactNumber } from '../src/format.ts';

describe('compactNumber', () => {
  it('keeps small numbers readable', () => {
    expect(compactNumber(0)).toBe('0');
    expect(compactNumber(7)).toBe('7');
    expect(compactNumber(12.34)).toBe('12.3');
    expect(compactNumber(12.0)).toBe('12');
    expect(compactNumber('45.5')).toBe('45.5');
    expect(compactNumber(999.4)).toBe('999.4');
    expect(compactNumber(null)).toBe('0');
  });
  it('uses a comma up to four digits', () => {
    expect(compactNumber(999.96)).toBe('1,000');
    expect(compactNumber(1234.5)).toBe('1,235');
    expect(compactNumber(9999.4)).toBe('9,999');
  });
  it('shortens bigger numbers to at most four characters plus a suffix', () => {
    expect(compactNumber(9999.6)).toBe('10k');
    expect(compactNumber(12345)).toBe('12.3k');
    expect(compactNumber(123456)).toBe('123k');
    expect(compactNumber(999_700)).toBe('1M');
    expect(compactNumber(1_234_567)).toBe('1.2M');
    expect(compactNumber(-12345)).toBe('-12.3k');
  });
  it('never gets longer than six characters for realistic values', () => {
    for (let v = 0; v < 5e7; v = v * 1.37 + 0.7) expect(compactNumber(v).length).toBeLessThanOrEqual(6);
  });
});
