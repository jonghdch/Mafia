import type { GameMode, Role, SpecialRoles, Team } from './types.js';

export type RoleCounts = Record<Role, number>;

/** Classic role distribution by player count. Single place to change later. */
export const CLASSIC_ROLE_TABLE: Readonly<Record<number, RoleCounts>> = {
  5: { mafia: 1, doctor: 1, police: 1, citizen: 2 },
  6: { mafia: 2, doctor: 1, police: 1, citizen: 2 },
  7: { mafia: 2, doctor: 1, police: 1, citizen: 3 },
  8: { mafia: 2, doctor: 1, police: 1, citizen: 4 },
};

/** Basic mode: mafia and citizens only (no doctor/police). */
export const BASIC_ROLE_TABLE: Readonly<Record<number, RoleCounts>> = {
  5: { mafia: 1, doctor: 0, police: 0, citizen: 4 },
  6: { mafia: 1, doctor: 0, police: 0, citizen: 5 },
  7: { mafia: 2, doctor: 0, police: 0, citizen: 5 },
  8: { mafia: 2, doctor: 0, police: 0, citizen: 6 },
};

export const ROLE_TABLES: Readonly<Record<GameMode, Readonly<Record<number, RoleCounts>>>> = {
  classic: CLASSIC_ROLE_TABLE,
  basic: BASIC_ROLE_TABLE,
};

/** Kept for existing callers: the classic table. */
export const ROLE_TABLE = CLASSIC_ROLE_TABLE;

export const DEFAULT_MODE: GameMode = 'classic';

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 8;
export const DEFAULT_MAX_DAYS = 10;

export function teamOf(role: Role): Team {
  return role === 'mafia' ? 'mafia' : 'citizens';
}

export function expandRoles(counts: RoleCounts): Role[] {
  const roles: Role[] = [];
  for (const r of ['mafia', 'doctor', 'police', 'citizen'] as const) {
    for (let i = 0; i < counts[r]; i++) roles.push(r);
  }
  return roles;
}

/**
 * 방장이 정한 직업 구성을 n명에 쓸 수 있는가. 마피아 1명 이상이고 나머지보다 적어야 하며(같으면 바로 마피아 승리),
 * 의사·경찰은 0~1명(밤 행동이 한 사람 몫), 베이직은 의사·경찰 없음, 시민은 0명 이상.
 */
export function rolesFit(mode: GameMode, r: SpecialRoles, n: number): boolean {
  const int = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0;
  if (!int(r.mafia) || !int(r.doctor) || !int(r.police)) return false;
  if (r.mafia < 1 || r.mafia * 2 >= n) return false;
  if (r.doctor > 1 || r.police > 1) return false;
  if (mode === 'basic' && (r.doctor > 0 || r.police > 0)) return false;
  return r.mafia + r.doctor + r.police <= n;
}

/** 정한 몫 + 나머지 시민 */
export function countsFor(r: SpecialRoles, n: number): RoleCounts {
  return { mafia: r.mafia, doctor: r.doctor, police: r.police, citizen: n - r.mafia - r.doctor - r.police };
}
