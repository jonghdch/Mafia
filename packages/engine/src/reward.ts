import { teamOf } from './roles.js';
import type { GameResult, Role } from './types.js';

/**
 * 판이 끝났을 때 받는 경험치 (사용자 2026-10-20: 진 팀은 적게, 채팅을 많이 칠수록 조금 더).
 * 수치는 플레이하며 조정한다. 대화 보너스 상한은 승패 차이보다 작게 둬서 말만 많이 해서는 이긴 사람을 넘지 못한다.
 */
export const EXP_BY_OUTCOME = { win: 100, draw: 60, loss: 40 } as const;
/** 공개 대화 한 줄당 */
export const CHAT_EXP_PER_LINE = 2;
export const CHAT_EXP_CAP = 30;

export type Outcome = keyof typeof EXP_BY_OUTCOME;

export interface ExpReward {
  outcome: Outcome;
  base: number;
  chat: number;
  total: number;
}

/** 끝난 판(view 또는 상태)에서 한 사람의 보상. 아직 안 끝났거나 직업을 모르면 null */
export function expReward(
  game: {
    result: GameResult | null;
    players: readonly { id: string; role?: Role | null }[];
    messages: readonly { playerId: string }[];
  },
  playerId: string,
): ExpReward | null {
  const role = game.players.find((p) => p.id === playerId)?.role;
  if (!game.result || !role) return null;
  const outcome: Outcome = game.result === 'draw' ? 'draw' : game.result === teamOf(role) ? 'win' : 'loss';
  const lines = game.messages.filter((m) => m.playerId === playerId).length;
  const chat = Math.min(lines * CHAT_EXP_PER_LINE, CHAT_EXP_CAP);
  const base = EXP_BY_OUTCOME[outcome];
  return { outcome, base, chat, total: base + chat };
}
