import { alive, culpritSide, fail, hardOptions, ok, playerByRole, theCase } from './rules.js';
import { scoreMystery } from './scoring.js';
import type { MysteryAction, MysteryActionResult, MysteryPlayer, MysteryResult, MysteryState, MysteryVote } from './types.js';

// 지목·재투표·판 끝내기 (승자 판정. 점수는 scoring.ts)

function majority(values: string[]): string | null {
  const count = new Map<string, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  const max = Math.max(0, ...count.values());
  const top = [...count.entries()].filter(([, n]) => n === max);
  return max > 0 && top.length === 1 ? top[0]![0] : null;
}

function tally(votes: Record<string, MysteryVote>): { top: string[]; max: number } {
  const count = new Map<string, number>();
  for (const v of Object.values(votes)) count.set(v.targetId, (count.get(v.targetId) ?? 0) + 1);
  const max = Math.max(0, ...count.values());
  return { top: max > 0 ? [...count.entries()].filter(([, n]) => n === max).map(([id]) => id) : [], max };
}

export function resolveAccusation(s: MysteryState): MysteryState {
  const { top } = tally(s.votes);
  if (s.match === 'team' && s.phase === 'accuse' && top.length > 1) {
    // 동률이면 동률 후보끼리 재투표 한 번 (사용자 2026-10-20)
    return { ...s, phase: 'revote', ready: [], votes: {}, candidates: top };
  }
  return finish(s, top.length === 1 ? top[0]! : null);
}

export function finish(s: MysteryState, accused: string | null): MysteryState {
  const c = theCase(s);
  const culpritId = playerByRole(s, c.roleId)!;
  const accompliceId = playerByRole(s, c.accompliceRoleId);
  const caught = accused === culpritId;
  const hardAnswer = c.hard ? { evidence: c.hard.evidence.answer, method: c.hard.method.answer } : null;
  const hardRight = (v: MysteryVote | undefined) =>
    s.difficulty !== 'hard' || (!!v && !!hardAnswer && v.evidence === hardAnswer.evidence && v.method === hardAnswer.method);

  let winners: string[];
  const investigators = s.players.filter((p) => !culpritSide(s, p.id)).map((p) => p.id);
  const side = s.players.filter((p) => culpritSide(s, p.id)).map((p) => p.id);
  if (s.match === 'team') {
    // 팀 답 = 지목한 사람들의 최다 답
    const voters = Object.values(s.votes);
    const teamHard =
      s.difficulty !== 'hard' ||
      (!!hardAnswer &&
        majority(voters.map((v) => v.evidence ?? '')) === hardAnswer.evidence &&
        majority(voters.map((v) => v.method ?? '')) === hardAnswer.method);
    winners = caught && teamHard ? investigators : side;
  } else {
    const right = investigators.filter((id) => s.votes[id]?.targetId === culpritId && hardRight(s.votes[id]));
    winners = caught ? right : [...right, ...side];
  }

  const scores = scoreMystery(s, culpritId, caught, hardRight);
  const result: MysteryResult = { culpritId, accompliceId, accused, caught, winners, scores };
  return { ...s, phase: 'ended', ready: [], result };
}

/** 지목 (첫 지목·재투표). 살아 있는 모두가 냈으면 바로 집계 */
export function accuse(s: MysteryState, me: MysteryPlayer, a: Extract<MysteryAction, { type: 'accuse' }>): MysteryActionResult {
  if (s.phase !== 'accuse' && s.phase !== 'revote') return fail('wrong_phase');
  const pool = (s.candidates ?? s.players.map((p) => p.id)).filter((id) => s.players.find((p) => p.id === id)?.alive);
  if (!pool.includes(a.targetId) || a.targetId === me.id) return fail('invalid_target');
  const vote: MysteryVote = { targetId: a.targetId };
  if (s.difficulty === 'hard') {
    const opts = hardOptions(s.scenario)!;
    if (!a.evidence || !a.method || !opts.evidence.includes(a.evidence) || !opts.method.includes(a.method)) {
      return fail('invalid_answer');
    }
    vote.evidence = a.evidence;
    vote.method = a.method;
  }
  const next = { ...s, votes: { ...s.votes, [me.id]: vote } };
  return ok(alive(s).every((p) => p.id in next.votes) ? resolveAccusation(next) : next);
}
