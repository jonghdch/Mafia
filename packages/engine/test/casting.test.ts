import { describe, expect, it } from 'vitest';
import {
  applyCasting,
  castingDone,
  createCasting,
  createMystery,
  fillCasting,
  getCastingView,
  setupMystery,
  type CastingState,
} from '../src/index.js';
import { sampleScenario } from './fixtures/sampleScenario.js';

// 배역 고르기 (design.md "배정" 2026-11-24 "배역은 스스로 정하도록")
// sampleScenario: 꼭 필요한 배역 4개(정원사·집사·조카·요리사) + 빠질 수 있는 손님 1개, 인원 4~5

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isAI: false }));
const start = (n: number, seed = 1) => createCasting({ scenario: sampleScenario, players: seats(n), seed });

function pick(s: CastingState, playerId: string, roleId: string): CastingState {
  const r = applyCasting(s, { type: 'pick', playerId, roleId });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe('casting', () => {
  it('one role per person: the first to pick keeps it, others get role_taken', () => {
    let s = pick(start(4), 'p1', 'gardener');
    expect(applyCasting(s, { type: 'pick', playerId: 'p2', roleId: 'gardener' })).toEqual({ ok: false, error: 'role_taken' });
    s = pick(s, 'p2', 'butler');
    expect(s.picks).toEqual({ p1: 'gardener', p2: 'butler' });
  });

  it('a person can change their pick, which frees the old role, or take it back', () => {
    let s = pick(start(4), 'p1', 'gardener');
    s = pick(s, 'p1', 'niece');
    expect(s.picks).toEqual({ p1: 'niece' });
    s = pick(s, 'p2', 'gardener');
    const r = applyCasting(s, { type: 'unpick', playerId: 'p1' });
    expect(r.ok && r.state.picks).toEqual({ p2: 'gardener' });
  });

  it('refuses unknown players and roles', () => {
    expect(applyCasting(start(4), { type: 'pick', playerId: 'x', roleId: 'gardener' })).toEqual({ ok: false, error: 'unknown_player' });
    expect(applyCasting(start(4), { type: 'pick', playerId: 'p1', roleId: 'nope' })).toEqual({ ok: false, error: 'invalid_target' });
  });

  it('optional roles can only take the seats left after the required roles', () => {
    // 4명 = 꼭 필요한 배역 수 → 손님은 고를 수 없다
    expect(applyCasting(start(4), { type: 'pick', playerId: 'p1', roleId: 'guest' })).toEqual({ ok: false, error: 'role_closed' });
    expect(getCastingView(start(4), 'p1').roles.find((r) => r.id === 'guest')!.open).toBe(false);
    // 5명 = 빠질 수 있는 자리 1개 → 한 사람은 손님을 고를 수 있다
    const s = pick(start(5), 'p1', 'guest');
    expect(applyCasting(s, { type: 'pick', playerId: 'p1', roleId: 'guest' }).ok).toBe(true);
  });

  it('is done when everyone has picked', () => {
    let s = start(4);
    for (const [p, r] of [['p1', 'gardener'], ['p2', 'butler'], ['p3', 'niece']] as const) s = pick(s, p, r);
    expect(castingDone(s)).toBe(false);
    s = pick(s, 'p4', 'cook');
    expect(castingDone(s)).toBe(true);
  });

  it('on timeout keeps the picks and puts the rest into the remaining roles, required roles first', () => {
    const s = pick(start(4, 3), 'p1', 'cook');
    const a = fillCasting(s);
    expect(a.p1).toBe('cook');
    expect(Object.values(a).sort()).toEqual(['butler', 'cook', 'gardener', 'niece']);
    expect(fillCasting(s)).toEqual(a);
    // 5명: 꼭 필요한 배역 4개가 모두 들어가고 남은 한 자리는 손님
    expect(Object.values(fillCasting(start(5, 9))).sort()).toEqual(['butler', 'cook', 'gardener', 'guest', 'niece']);
  });

  it('the view shows names, public profiles and who took what, never sides, secrets or the culprit', () => {
    const s = pick(start(4), 'p2', 'butler');
    const v = getCastingView(s, 'p1');
    expect(v.roles.find((r) => r.id === 'butler')).toEqual({ id: 'butler', name: '집사', profile: '저택의 모든 열쇠를 가진다.', takenBy: 'p2', open: false });
    expect(v.players.find((p) => p.id === 'p2')!.roleId).toBe('butler');
    expect(v.seats).toBe(4);
    const text = JSON.stringify(v);
    for (const r of sampleScenario.roles) expect(text).not.toContain(r.secret);
    expect(text).not.toContain('candidate');
    expect(text).not.toContain(sampleScenario.culprits[0]!.motive);
    // 관전자는 고를 수 없다
    expect(getCastingView(s, null).roles.every((r) => !r.open)).toBe(true);
  });

  it('refuses a player count outside the story range', () => {
    expect(() => start(3)).toThrow(/players/);
  });
});

describe('setupMystery with chosen roles', () => {
  const ids = ['p1', 'p2', 'p3', 'p4', 'p5'];
  const chosen = { p1: 'guest', p2: 'gardener', p3: 'butler', p4: 'niece', p5: 'cook' };

  it('keeps the chosen roles and picks the culprit among candidates in play', () => {
    const culprits = new Set<string>();
    for (let seed = 0; seed < 30; seed++) {
      const g = setupMystery(sampleScenario, ids, seed, chosen);
      expect(g.assignment).toEqual(chosen);
      culprits.add(g.culprit);
    }
    expect([...culprits].sort()).toEqual(['butler', 'gardener']);
  });

  it('refuses a chosen set that misses a required role, repeats a role or leaves someone out', () => {
    expect(() => setupMystery(sampleScenario, ids.slice(0, 4), 1, { p1: 'guest', p2: 'gardener', p3: 'butler', p4: 'niece' })).toThrow(/required/);
    expect(() => setupMystery(sampleScenario, ids, 1, { ...chosen, p1: 'cook' })).toThrow(/duplicate/);
    expect(() => setupMystery(sampleScenario, ids, 1, { p1: 'guest' })).toThrow(/every player/);
  });

  it('createMystery starts reading with the chosen roles', () => {
    const s = createMystery({ scenario: sampleScenario, players: seats(5), seed: 4, assignment: chosen });
    expect(s.phase).toBe('reading');
    expect(Object.fromEntries(s.players.map((p) => [p.id, p.roleId]))).toEqual(chosen);
  });

  // 회귀: 인원이 하나로 정해진 이야기(저택 = 5명, 사용자 2026-11-26 "무조건 5명이서 할 수 있게")는 그 수가 아니면 시작하지 않는다
  it('a story with a fixed count (min = max) refuses any other number of players', () => {
    const fixed = {
      ...sampleScenario,
      players: { min: 5, max: 5 },
      roles: sampleScenario.roles.map((r) => ({ ...r, optional: undefined })),
    };
    for (const n of [4, 6]) {
      expect(() => createCasting({ scenario: fixed, players: seats(n), seed: 1 })).toThrow(/players: 5~5/);
      expect(() => setupMystery(fixed, seats(n).map((p) => p.id), 1)).toThrow(/players: 5~5/);
    }
    const s = createCasting({ scenario: fixed, players: seats(5), seed: 1 });
    expect(getCastingView(s, 'p1').roles.every((r) => r.open)).toBe(true);
  });
});

