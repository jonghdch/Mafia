import type { GameMode, Phase } from './types.js';

/** 모드와 상관없이 고정인 낮 단계 길이(초). 방 설정은 이걸 뺀 나머지를 나눈다. */
export const FIXED_SEC = { vote: 30, lastWords: 60, finalVote: 20 } as const;

export interface RoomTimes {
  nightSec: number;
  daySec: number;
}

/** 모드별 기본 시간 (플레이하며 조정) */
export const DEFAULT_TIMES: Readonly<Record<GameMode, RoomTimes>> = {
  basic: { nightSec: 30, daySec: 180 },
  classic: { nightSec: 60, daySec: 300 },
};

/** 밤 30초~3분 (30초 단위) */
export const NIGHT_SEC_OPTIONS: readonly number[] = [30, 60, 90, 120, 150, 180];
/** 낮 3~10분 (1분 단위) */
export const DAY_SEC_OPTIONS: readonly number[] = [180, 240, 300, 360, 420, 480, 540, 600];

export function isValidTimes(nightSec: unknown, daySec: unknown): boolean {
  return (
    typeof nightSec === 'number' && typeof daySec === 'number' &&
    NIGHT_SEC_OPTIONS.includes(nightSec) && DAY_SEC_OPTIONS.includes(daySec)
  );
}

export interface DayPlan {
  freeTalk: number;
  discussion: number;
  vote: number;
  lastWords: number;
  finalVote: number;
}

/**
 * 낮 한 번의 단계별 길이(초).
 * 베이직: 토론 = 낮 - 투표. 클래식: 고정 110초를 뺀 나머지를 자유발언 : 토론 = 3 : 2
 * (토론을 반올림하고 자유발언이 나머지를 가진다).
 */
export function dayPlan(mode: GameMode, daySec: number): DayPlan {
  if (mode === 'basic') {
    return { freeTalk: 0, discussion: daySec - FIXED_SEC.vote, vote: FIXED_SEC.vote, lastWords: 0, finalVote: 0 };
  }
  const rest = daySec - FIXED_SEC.vote - FIXED_SEC.lastWords - FIXED_SEC.finalVote;
  const discussion = Math.round((rest * 2) / 5);
  return {
    freeTalk: rest - discussion,
    discussion,
    vote: FIXED_SEC.vote,
    lastWords: FIXED_SEC.lastWords,
    finalVote: FIXED_SEC.finalVote,
  };
}

/** 방 설정으로 본 단계 길이(초). 설정과 무관한 단계(아침 등)는 0 */
export function phaseSeconds(mode: GameMode, phase: Phase, times: RoomTimes): number {
  if (phase === 'night') return times.nightSec;
  const plan = dayPlan(mode, times.daySec);
  switch (phase) {
    case 'free_talk': return plan.freeTalk;
    case 'discussion': return plan.discussion;
    case 'vote': return plan.vote;
    case 'last_words': return plan.lastWords;
    case 'final_vote': return plan.finalVote;
    default: return 0;
  }
}
