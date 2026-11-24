import { culpritSide } from './rules.js';
import type { MysteryMarks, MysteryScore, MysteryState } from './types.js';

// 판이 끝날 때 사람별 점수·등수·EXP (개인 목표·정답·도주·대화량)

/** 보상 점수(임시, 사용자 2026-10-20 "플레이해보면서") */
/** answer = 지목 답(동기·수단·수법) 하나 (사용자 2026-11-17, 값은 Claude 임시) */
export const MYSTERY_POINTS = { correct: 3, answer: 1, goal: 2, escaped: 3 } as const;
/** 등수별 EXP: 1등·2등·3등, 그 밖 */
export const MYSTERY_EXP_BY_RANK = [120, 100, 80] as const;
export const MYSTERY_EXP_REST = 60;
const CHAT_EXP_PER_LINE = 2;
const CHAT_EXP_CAP = 30;

/** marks = 지목 답 채점 결과 (채점 전이면 null). 범인을 맞힌 사람의 답만 점수에 든다 (Claude 판단: 동기·수법은 그 범인의 것) */
export function scoreMystery(s: MysteryState, culpritId: string, caught: boolean, marks: Record<string, MysteryMarks> | null): MysteryScore[] {
  const goalsOf = (playerId: string) => {
    const role = s.scenario.roles.find((r) => r.id === s.players.find((p) => p.id === playerId)!.roleId)!;
    return (role.goals ?? []).filter((g) => s.holders[g.clueId]?.includes(playerId)).map((g) => g.id);
  };
  const raw = s.players.map((p) => {
    const onSide = culpritSide(s, p.id);
    const vote = s.votes[p.id];
    const correct = !onSide && vote?.targetId === culpritId;
    const m = correct ? marks?.[p.id] : undefined;
    const answers = m ? Object.values(m).filter(Boolean).length : 0;
    const goals = goalsOf(p.id);
    const escaped = onSide && !caught;
    const points =
      (correct ? MYSTERY_POINTS.correct : 0) +
      answers * MYSTERY_POINTS.answer +
      goals.length * MYSTERY_POINTS.goal +
      (escaped ? MYSTERY_POINTS.escaped : 0);
    const lines = s.messages.filter((m) => m.playerId === p.id).length;
    return { id: p.id, points, correct, answers, goals, escaped, chat: Math.min(lines * CHAT_EXP_PER_LINE, CHAT_EXP_CAP) };
  });
  return raw.map((r) => {
    const rank = 1 + raw.filter((x) => x.points > r.points).length;
    return { ...r, rank, exp: (MYSTERY_EXP_BY_RANK[rank - 1] ?? MYSTERY_EXP_REST) + r.chat };
  });
}
