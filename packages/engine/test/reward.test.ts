import { describe, expect, it } from 'vitest';
import { CHAT_EXP_CAP, CHAT_EXP_PER_LINE, EXP_BY_OUTCOME, expReward } from '../src/reward.js';

const players = [
  { id: 'm1', role: 'mafia' as const },
  { id: 'c1', role: 'citizen' as const },
  { id: 'd1', role: 'doctor' as const },
];
const say = (playerId: string, n: number) => Array.from({ length: n }, () => ({ playerId }));

describe('expReward', () => {
  it('the winning team gets more than the losing team', () => {
    const r = { result: 'mafia' as const, players, messages: [] };
    expect(expReward(r, 'm1')).toEqual({ outcome: 'win', base: EXP_BY_OUTCOME.win, chat: 0, total: EXP_BY_OUTCOME.win });
    expect(expReward(r, 'c1')).toEqual({ outcome: 'loss', base: EXP_BY_OUTCOME.loss, chat: 0, total: EXP_BY_OUTCOME.loss });
    expect(EXP_BY_OUTCOME.loss).toBeLessThan(EXP_BY_OUTCOME.win);
    expect(expReward({ ...r, result: 'citizens' }, 'd1')?.outcome).toBe('win');
  });

  it('a draw sits between win and loss', () => {
    const r = expReward({ result: 'draw', players, messages: [] }, 'c1')!;
    expect(r.outcome).toBe('draw');
    expect(r.base).toBeGreaterThan(EXP_BY_OUTCOME.loss);
    expect(r.base).toBeLessThan(EXP_BY_OUTCOME.win);
  });

  it('more public chat lines give a little more, up to a cap', () => {
    const r = { result: 'citizens' as const, players, messages: [...say('c1', 5), ...say('m1', 100)] };
    expect(expReward(r, 'c1')?.chat).toBe(5 * CHAT_EXP_PER_LINE);
    expect(expReward(r, 'c1')?.total).toBe(EXP_BY_OUTCOME.win + 5 * CHAT_EXP_PER_LINE);
    expect(expReward(r, 'm1')?.chat).toBe(CHAT_EXP_CAP);
    expect(expReward(r, 'd1')?.chat).toBe(0);
    expect(CHAT_EXP_CAP).toBeLessThan(EXP_BY_OUTCOME.win - EXP_BY_OUTCOME.loss);
  });

  it('no reward before the game ends or for unknown players / unknown roles', () => {
    expect(expReward({ result: null, players, messages: [] }, 'c1')).toBeNull();
    expect(expReward({ result: 'mafia', players, messages: [] }, 'nobody')).toBeNull();
    expect(expReward({ result: 'mafia', players: [{ id: 'x' }], messages: [] }, 'x')).toBeNull();
  });
});
