import { describe, expect, it } from 'vitest';
import { MYSTERY_MESSAGES } from '../src/protocol.js';
import { parseMysteryAction } from '../src/rooms/messages.js';

// 봉투 → 탁자 (사용자 2026-11-24): 공개에 놓은 자리, 탁자 위 옮기기
describe('parseMysteryAction: table', () => {
  it('place is a mystery message', () => {
    expect(MYSTERY_MESSAGES).toContain('place');
  });

  it('reveal takes an optional spot; both numbers or neither', () => {
    expect(parseMysteryAction('reveal', { clueId: 'will' })).toEqual({ type: 'reveal', clueId: 'will' });
    expect(parseMysteryAction('reveal', { clueId: 'will', x: 10, y: 20 })).toEqual({ type: 'reveal', clueId: 'will', x: 10, y: 20 });
    expect(parseMysteryAction('reveal', { clueId: 'will', x: 10 })).toBeNull();
    expect(parseMysteryAction('reveal', { clueId: 'will', x: '10', y: 20 })).toBeNull();
  });

  it('place needs an item and a spot', () => {
    expect(parseMysteryAction('place', { itemId: 'will', x: 1.5, y: 99 })).toEqual({ type: 'place', itemId: 'will', x: 1.5, y: 99 });
    expect(parseMysteryAction('place', { itemId: 'will', x: 1 })).toBeNull();
    expect(parseMysteryAction('place', { x: 1, y: 2 })).toBeNull();
    expect(parseMysteryAction('place', { itemId: 'will', x: Infinity, y: 2 })).toBeNull();
  });

  it('photo needs a frame of four numbers', () => {
    expect(MYSTERY_MESSAGES).toContain('photo');
    expect(parseMysteryAction('photo', { frame: { x: 1, y: 2, w: 24, h: 42.7 } })).toEqual({ type: 'photo', frame: { x: 1, y: 2, w: 24, h: 42.7 } });
    expect(parseMysteryAction('photo', { frame: { x: 1, y: 2, w: 24 } })).toBeNull();
    expect(parseMysteryAction('photo', {})).toBeNull();
  });
});
