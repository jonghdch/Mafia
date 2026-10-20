import { describe, expect, it } from 'vitest';
import { ConfigError, createGame, rolesFit, type SpecialRoles } from '../src/index.js';

// 방장이 고치는 직업 구성 (사용자 2026-10-21 "기본 값을 저렇게 제공하고 방장이 수정할 수 있게 해").
// 마피아·의사·경찰만 정하고 시민은 실제 인원에서 나머지
const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isAI: false }));
const count = (roles: string[], r: string) => roles.filter((x) => x === r).length;

describe('custom roles', () => {
  it('uses the given mafia/doctor/police and fills the rest with citizens', () => {
    const s = createGame({ players: seats(8), seed: 3, mode: 'classic', roles: { mafia: 3, doctor: 0, police: 1 } });
    const roles = s.players.map((p) => p.role);
    expect([count(roles, 'mafia'), count(roles, 'doctor'), count(roles, 'police'), count(roles, 'citizen')]).toEqual([3, 0, 1, 4]);
  });

  it('with fewer people than planned, citizens shrink', () => {
    const s = createGame({ players: seats(5), seed: 3, mode: 'classic', roles: { mafia: 2, doctor: 1, police: 1 } });
    expect(count(s.players.map((p) => p.role), 'citizen')).toBe(1);
  });

  it('refuses a set that cannot be played: mafia not fewer than the rest, none, more than one doctor/police, specials in basic', () => {
    const bad: [number, SpecialRoles, 'classic' | 'basic'][] = [
      [6, { mafia: 3, doctor: 1, police: 1 }, 'classic'],
      [5, { mafia: 0, doctor: 1, police: 1 }, 'classic'],
      [8, { mafia: 2, doctor: 2, police: 1 }, 'classic'],
      [8, { mafia: 2, doctor: 1, police: 0 }, 'basic'],
      [5, { mafia: 1.5, doctor: 0, police: 0 }, 'basic'],
    ];
    for (const [n, roles, mode] of bad) {
      expect(rolesFit(mode, roles, n)).toBe(false);
      expect(() => createGame({ players: seats(n), seed: 1, mode, roles })).toThrow(ConfigError);
      try {
        createGame({ players: seats(n), seed: 1, mode, roles });
      } catch (e) {
        expect((e as ConfigError).code).toBe('invalid_roles');
      }
    }
    expect(rolesFit('classic', { mafia: 2, doctor: 1, police: 1 }, 5)).toBe(true);
    expect(rolesFit('basic', { mafia: 3, doctor: 0, police: 0 }, 7)).toBe(true);
  });

  it('without roles the table for the actual count is used, as before', () => {
    const s = createGame({ players: seats(5), seed: 1, mode: 'classic' });
    expect(count(s.players.map((p) => p.role), 'mafia')).toBe(1);
  });
});
