import { culpritSide, fail, ok, playerByRole, theCase } from './rules.js';
import { scoreMystery } from './scoring.js';
import { ANSWER_TEXT_MAX, type MysteryAction, type MysteryActionResult, type MysteryAnswer, type MysteryMarks, type MysteryPlayer, type MysteryResult, type MysteryState, type MysteryVote } from './types.js';

// 지목·판 끝내기 (승자 판정. 점수는 scoring.ts)

function tally(votes: Record<string, MysteryVote>): { top: string[]; max: number } {
  const count = new Map<string, number>();
  for (const v of Object.values(votes)) count.set(v.targetId, (count.get(v.targetId) ?? 0) + 1);
  const max = Math.max(0, ...count.values());
  return { top: max > 0 ? [...count.entries()].filter(([, n]) => n === max).map(([id]) => id) : [], max };
}

export function resolveAccusation(s: MysteryState): MysteryState {
  const { top } = tally(s.votes);
  return finish(s, top.length === 1 ? top[0]! : null);
}

export function finish(s: MysteryState, accused: string | null): MysteryState {
  const c = theCase(s);
  const culpritId = playerByRole(s, c.roleId)!;
  const accompliceId = playerByRole(s, c.accompliceRoleId);
  const caught = accused === culpritId;

  // 승패는 범인 지목으로만 정한다. 지목 답(동기·수단·수법)은 점수에만 (사용자 2026-11-17 "점수에만")
  const investigators = s.players.filter((p) => !culpritSide(s, p.id)).map((p) => p.id);
  const side = s.players.filter((p) => culpritSide(s, p.id)).map((p) => p.id);
  // 각자 범인을 적어 내고 맞힌 사람만 이긴다. 범인 쪽은 가장 많이 지목되지 않으면 이긴다
  const right = investigators.filter((id) => s.votes[id]?.targetId === culpritId);
  const winners = caught ? right : [...right, ...side];

  // 지목 답 채점은 서버가 끝난 뒤 grade 로 넣는다. 그 전 점수에는 지목 답 점수가 없다
  const scores = scoreMystery(s, culpritId, caught, null);
  const result: MysteryResult = { culpritId, accompliceId, accused, caught, winners, scores, graded: false };
  return { ...s, phase: 'ended', ready: [], result, marks: null };
}

/** 지목 답 채점 결과를 넣고 점수를 다시 매긴다. 끝난 뒤 한 번만. 답을 낸 사람 것만 받는다 */
export function grade(s: MysteryState, marks: Record<string, MysteryMarks>): MysteryActionResult {
  if (s.phase !== 'ended' || !s.result || s.result.graded) return fail('wrong_phase');
  const kept: Record<string, MysteryMarks> = {};
  for (const id of Object.keys(s.answers)) {
    const m = marks[id];
    kept[id] = { motive: m?.motive === true, means: m?.means === true, method: m?.method === true };
  }
  const scores = scoreMystery(s, s.result.culpritId, s.result.caught, kept);
  return ok({ ...s, marks: kept, result: { ...s.result, scores, graded: true } });
}

const answerText = (t: unknown) => (typeof t === 'string' ? t.trim() : '');

/** 지목. 모두가 냈으면 바로 집계 */
export function accuse(s: MysteryState, me: MysteryPlayer, a: Extract<MysteryAction, { type: 'accuse' }>): MysteryActionResult {
  if (s.phase !== 'accuse') return fail('wrong_phase');
  if (!s.players.some((p) => p.id === a.targetId) || a.targetId === me.id) return fail('invalid_target');
  const vote: MysteryVote = { targetId: a.targetId };
  let answers = s.answers;
  // 범인 쪽이 아니면 동기·수단·수법을 글로 (사용자 2026-11-17)
  if (!culpritSide(s, me.id)) {
    const answer: MysteryAnswer = { motive: answerText(a.answer?.motive), means: answerText(a.answer?.means), method: answerText(a.answer?.method) };
    if (Object.values(answer).some((t) => t.length < 1 || t.length > ANSWER_TEXT_MAX)) return fail('invalid_answer');
    answers = { ...answers, [me.id]: answer };
  }
  const next = { ...s, votes: { ...s.votes, [me.id]: vote }, answers };
  return ok(s.players.every((p) => p.id in next.votes) ? resolveAccusation(next) : next);
}
