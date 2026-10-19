import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/profile.js';

describe('room password check', () => {
  it('accepts the right pin and rejects wrong or non-string input', () => {
    const h = hashPassword('1234');
    expect(verifyPassword('1234', h)).toBe(true);
    expect(verifyPassword('1235', h)).toBe(false);
    expect(verifyPassword(undefined, h)).toBe(false);
    expect(verifyPassword(1234, h)).toBe(false);
    expect(verifyPassword('1234', 'garbage')).toBe(false);
  });

  it('salts per room and keeps the pin out of the stored value', () => {
    const a = hashPassword('1234');
    const b = hashPassword('1234');
    expect(a).not.toBe(b);
    expect(a).not.toContain('1234');
  });

  it('is cheap: a wrong-pin flood does not block the event loop', () => {
    const h = hashPassword('1234');
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) verifyPassword('0000', h);
    expect(performance.now() - t0).toBeLessThan(50);
  });
});
