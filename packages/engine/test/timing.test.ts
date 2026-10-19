import { describe, expect, it } from 'vitest';
import {
  DAY_SEC_OPTIONS,
  DEFAULT_TIMES,
  FIXED_SEC,
  NIGHT_SEC_OPTIONS,
  dayPlan,
  isValidTimes,
  phaseSeconds,
} from '../src/index.js';

describe('time defaults and ranges', () => {
  it('per-mode defaults', () => {
    expect(DEFAULT_TIMES.basic).toEqual({ nightSec: 30, daySec: 180 });
    expect(DEFAULT_TIMES.classic).toEqual({ nightSec: 60, daySec: 300 });
  });
  it('night 30-180 in 30s steps, day 180-600 in 60s steps', () => {
    expect(NIGHT_SEC_OPTIONS).toEqual([30, 60, 90, 120, 150, 180]);
    expect(DAY_SEC_OPTIONS).toEqual([180, 240, 300, 360, 420, 480, 540, 600]);
  });
  it('validates against the ranges', () => {
    expect(isValidTimes(30, 180)).toBe(true);
    expect(isValidTimes(180, 600)).toBe(true);
    for (const [n, d] of [[0, 180], [15, 180], [45, 180], [210, 180], [60, 120], [60, 190], [60, 660], [60.5, 300], ['60', 300]] as const) {
      expect(isValidTimes(n as never, d as never)).toBe(false);
    }
  });
});

describe('dayPlan', () => {
  it('fixed durations', () => {
    expect(FIXED_SEC).toEqual({ vote: 30, lastWords: 60, finalVote: 20 });
  });
  it('basic: discussion = day - 30, vote 30, nothing else', () => {
    expect(dayPlan('basic', 180)).toEqual({ freeTalk: 0, discussion: 150, vote: 30, lastWords: 0, finalVote: 0 });
    expect(dayPlan('basic', 600).discussion).toBe(570);
  });
  it('classic: rest after 110 fixed seconds splits free_talk : discussion = 3 : 2', () => {
    // 300 - 110 = 190 -> discussion round(76) = 76, free_talk 114
    expect(dayPlan('classic', 300)).toEqual({ freeTalk: 114, discussion: 76, vote: 30, lastWords: 60, finalVote: 20 });
    // 180 - 110 = 70 -> 28 / 42
    expect(dayPlan('classic', 180)).toEqual({ freeTalk: 42, discussion: 28, vote: 30, lastWords: 60, finalVote: 20 });
    // 240 - 110 = 130 -> discussion 52, free_talk 78
    expect(dayPlan('classic', 240)).toMatchObject({ freeTalk: 78, discussion: 52 });
  });
  it('rounds to whole seconds, free_talk keeps the remainder, and the parts sum to the day', () => {
    for (const day of DAY_SEC_OPTIONS) {
      const p = dayPlan('classic', day);
      expect(Number.isInteger(p.freeTalk) && Number.isInteger(p.discussion)).toBe(true);
      expect(p.freeTalk + p.discussion + p.vote + p.lastWords + p.finalVote).toBe(day);
      expect(p.freeTalk).toBeGreaterThanOrEqual(p.discussion);
    }
    // 360 - 110 = 250 -> discussion 100, free_talk 150
    expect(dayPlan('classic', 360)).toMatchObject({ freeTalk: 150, discussion: 100 });
    // 420 - 110 = 310 -> discussion 124, free_talk 186
    expect(dayPlan('classic', 420)).toMatchObject({ freeTalk: 186, discussion: 124 });
  });
});

describe('phaseSeconds', () => {
  it('maps a phase to its length for given settings', () => {
    const t = DEFAULT_TIMES.classic;
    expect(phaseSeconds('classic', 'night', t)).toBe(60);
    expect(phaseSeconds('classic', 'free_talk', t)).toBe(114);
    expect(phaseSeconds('classic', 'discussion', t)).toBe(76);
    expect(phaseSeconds('classic', 'vote', t)).toBe(30);
    expect(phaseSeconds('classic', 'last_words', t)).toBe(60);
    expect(phaseSeconds('classic', 'final_vote', t)).toBe(20);
    expect(phaseSeconds('basic', 'discussion', DEFAULT_TIMES.basic)).toBe(150);
    expect(phaseSeconds('basic', 'night', DEFAULT_TIMES.basic)).toBe(30);
    expect(phaseSeconds('basic', 'last_words', DEFAULT_TIMES.basic)).toBe(0);
    expect(phaseSeconds('classic', 'morning', t)).toBe(0);
  });
});
