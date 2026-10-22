import { cluesFor, type Scenario } from './scenario.js';
import { SEARCH_TRIES, type MysteryActionResult, type MysteryError, type MysteryPhase, type MysteryState } from './types.js';

// 조사·지목·점수·보기가 함께 쓰는 판 규칙 조회 (순수 함수). 공개 API 는 supportsHard·hardOptions 뿐 (game.ts 가 내보낸다)

export const fail = (error: MysteryError): MysteryActionResult => ({ ok: false, error });
export const ok = (state: MysteryState): MysteryActionResult => ({ ok: true, state });

/** 모든 사건에 증거·수법 보기가 있어야 어려움을 고를 수 있다 */
export function supportsHard(s: Scenario): boolean {
  return s.culprits.every((c) => !!c.hard);
}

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

/** 이번 라운드에 이 장소에서 찾을 수 있는 단서 (이번 사건, 풀린 라운드, 숨겨지지 않음) */
export function cluesAt(s: MysteryState, locationId: string): string[] {
  return cluesFor(s.scenario, s.setup.culprit)
    .filter((c) => c.round <= s.round && s.setup.placements[c.id] === locationId && !(c.id in s.hidden))
    .map((c) => c.id);
}

function triesUsed(s: MysteryState, playerId: string): number {
  return s.searches.filter((x) => x.round === s.round && x.playerId === playerId).length;
}

export function triesLeft(s: MysteryState, playerId: string): number {
  return Math.max(0, SEARCH_TRIES[s.difficulty] - triesUsed(s, playerId));
}

/** 범인이 숨길 수 있는 단서: 그 장소에 있고 아직 아무도 안 가진 것 */
export function hideable(s: MysteryState, locationId: string): string[] {
  return cluesAt(s, locationId).filter((id) => !(s.holders[id]?.length));
}

/** 숨기기를 정해야 하는 사람 = 이번 판 범인 쪽 중 실제로 있는 사람 */
export function hiders(s: MysteryState): string[] {
  return s.players.filter((p) => p.alive && culpritSide(s, p.id)).map((p) => p.id);
}

export const alive = (s: MysteryState) => s.players.filter((p) => p.alive);

export function hardOptions(s: Scenario): { evidence: string[]; method: string[] } | null {
  if (!supportsHard(s)) return null;
  // 모든 사건의 보기를 섞어서 보여 준다: 이번 사건의 보기만 보이면 범인이 누군지 드러난다
  const union = (k: 'evidence' | 'method') => [...new Set(s.culprits.flatMap((c) => c.hard![k].options))].sort();
  return { evidence: union('evidence'), method: union('method') };
}

export function enter(s: MysteryState, phase: MysteryPhase): MysteryState {
  const next: MysteryState = { ...s, phase, ready: [] };
  if (phase === 'investigate') {
    next.round = s.round + 1;
    next.moves = {};
    next.pending = {};
    next.hideDecided = [];
    next.killers = [];
  }
  if (phase === 'accuse') {
    next.votes = {};
    next.candidates = null;
  }
  return next;
}

/** 오프닝(라운드 0)에 쓴 줄 수 */
export function introLines(s: MysteryState, playerId: string): number {
  return s.messages.filter((m) => m.round === 0 && m.playerId === playerId).length;
}
