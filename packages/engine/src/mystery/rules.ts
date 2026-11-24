import { cluesFor } from './scenario.js';
import { type MysteryActionResult, type MysteryError, type MysteryPhase, type MysteryState } from './types.js';

// 조사·지목·점수·보기가 함께 쓰는 판 규칙 조회 (순수 함수)

export const fail = (error: MysteryError): MysteryActionResult => ({ ok: false, error });
export const ok = (state: MysteryState): MysteryActionResult => ({ ok: true, state });

export function theCase(s: MysteryState) {
  return s.scenario.culprits.find((c) => c.roleId === s.setup.culprit)!;
}

/** 범인 쪽(범인 + 이 사건의 공범) 배역인가 */
export function culpritSide(s: MysteryState, playerId: string): boolean {
  const role = s.players.find((p) => p.id === playerId)?.roleId;
  const c = theCase(s);
  return role === c.roleId || (c.accompliceRoleId !== undefined && role === c.accompliceRoleId);
}

export function playerByRole(s: MysteryState, roleId: string | undefined): string | null {
  return roleId === undefined ? null : (s.players.find((p) => p.roleId === roleId)?.id ?? null);
}

/**
 * 이 장소에서 찾을 수 있는 단서 (이번 사건). 라운드로 잠그지 않는다: 1라운드부터 모두 찾을 수 있다
 * (사용자 2026-11-19 "다음 라운드에만 얻을 수 있는 단서를 넣는건 에바야")
 */
export function cluesAt(s: MysteryState, locationId: string): string[] {
  return cluesFor(s.scenario, s.setup.culprit)
    .filter((c) => s.setup.placements[c.id] === locationId)
    .map((c) => c.id);
}

/** 마지막 라운드인가 (방장이 [다음 라운드]로 늘리기 전까지) */
export const lastRound = (s: MysteryState): boolean => s.round >= s.rounds;

export function enter(s: MysteryState, phase: MysteryPhase): MysteryState {
  const next: MysteryState = { ...s, phase, ready: [] };
  if (phase === 'investigate') {
    next.round = s.round + 1;
    next.moves = {};
    next.pending = {};
  }
  if (phase === 'accuse') next.votes = {};
  return next;
}

/** 오프닝(라운드 0)에 쓴 줄 수 */
export function introLines(s: MysteryState, playerId: string): number {
  return s.messages.filter((m) => m.round === 0 && m.playerId === playerId).length;
}
