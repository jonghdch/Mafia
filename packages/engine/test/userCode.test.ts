import { describe, expect, it } from 'vitest';
import { idCode, normalizeUserCode } from '../src/userCode.js';

describe('user code (profile card code, shared by web and server)', () => {
  // 웹 lib/profile.ts 에 있던 원래 함수가 낸 값 그대로 (옮기기 전 2026-10-28 에 찍은 값)
  it('keeps the exact values the profile card has always shown', () => {
    expect(['p1', 'abc-123', 'f47ac10b-58cc-4372-a567-0e02b2c3d479', ''].map(idCode)).toEqual([
      '0X134LZYNR1242',
      'C0UBHUOEE34FMG',
      'GYRYM0XNHTYB38',
      'LZB8BQG5A6JDF8',
    ]);
  });

  it('normalizes a typed code: trims, removes spaces, uppercases; anything else is null', () => {
    expect(normalizeUserCode('  s60wbijr6yygqj ')).toBe('S60WBIJR6YYGQJ');
    expect(normalizeUserCode('S60W BIJR 6YYG QJ')).toBe('S60WBIJR6YYGQJ');
    expect(normalizeUserCode('S60WBIJR6YYGQ')).toBeNull();
    expect(normalizeUserCode('S60WBIJR6YYGQJ!')).toBeNull();
    expect(normalizeUserCode(42)).toBeNull();
  });
});
