import { describe, expect, it } from 'vitest';
import { hashPassword, parseAiPersona, verifyPassword } from '../src/profile.js';

describe('AI clone persona', () => {
  it('keeps the model-only character fields and enforces the web length limits', () => {
    expect(parseAiPersona({ name: ' 고양이 ', photo: '', intro: ' 밤의 정찰자 ', personality: ' 새침한 반말 ' })).toEqual({
      name: '고양이',
      photo: '',
      intro: '밤의 정찰자',
      personality: '새침한 반말',
    });
    expect(parseAiPersona({ name: '고양이', photo: '', intro: '가'.repeat(41), personality: '' })).toBeUndefined();
    expect(parseAiPersona({ name: '고양이', photo: '', intro: '', personality: '가'.repeat(201) })).toBeUndefined();
    expect(parseAiPersona({ name: '고양이', photo: '', intro: 1, personality: '' })).toBeUndefined();
  });
});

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
