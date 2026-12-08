import { describe, expect, it } from 'vitest';
import { setupMystery, validateScenario, type Scenario } from '../src/mystery/scenario.js';
import { sampleScenario } from './fixtures/sampleScenario.js';

const clone = (): Scenario => JSON.parse(JSON.stringify(sampleScenario));
const players = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

/** 집사 사건 하나만 남긴 예시 이야기: 정원사는 일반 배역, 단서는 모두 공통 */
function onlyButler(): Scenario {
  const s = clone();
  s.culprits = s.culprits.filter((c) => c.roleId === 'butler');
  s.roles.find((r) => r.id === 'gardener')!.side = 'innocent';
  for (const c of s.clues) delete c.cases;
  return s;
}

describe('validateScenario', () => {
  it('accepts the sample', () => {
    expect(validateScenario(sampleScenario)).toEqual([]);
  });

  // 단서는 장소마다 숨은 자리가 있어야 행동으로 찾을 수 있다 (사용자 2026-10-23)
  it('every clue location needs a hidden spot', () => {
    const s = clone();
    delete s.clues[0]!.spots[s.clues[0]!.locations[0]!];
    s.clues[1]!.spots[s.clues[1]!.locations[0]!] = '  ';
    const errs = validateScenario(s);
    expect(errs).toContain(`clues.${s.clues[0]!.id}.spots.${s.clues[0]!.locations[0]}: 숨은 자리가 비어 있어요`);
    expect(errs).toContain(`clues.${s.clues[1]!.id}.spots.${s.clues[1]!.locations[0]}: 숨은 자리가 비어 있어요`);
  });

  // 장소에 가면 지도 대신 그 방 그림 (사용자 2026-10-23). 그림 주소는 선택, 쓰면 / 나 https:// 만
  it('a location image is optional; when set it must be a site path or https', () => {
    const s = clone();
    s.map.locations[0]!.image = '/rooms/study.webp';
    s.map.locations[1]!.image = 'https://example.com/a.png';
    expect(validateScenario(s)).toEqual([]);
    s.map.locations[1]!.image = 'javascript:alert(1)';
    expect(validateScenario(s)).toContain(`map.locations.${s.map.locations[1]!.id}.image: "/" 나 https:// 로 시작하는 주소만`);
  });

  it('reports missing ids and unknown references', () => {
    const s = clone();
    s.clues[0]!.locations = ['nowhere'];
    s.clues[1]!.pointsTo = 'ghost';
    s.culprits[0]!.roleId = 'cook';
    const errs = validateScenario(s);
    expect(errs).toContain('clues.mud.locations: 없는 장소 nowhere');
    expect(errs).toContain('clues.shears.pointsTo: 없는 배역 ghost');
    expect(errs).toContain('culprits.cook: 범인 후보(side=candidate) 배역이 아니에요');
  });

  it('lineup line is optional but 1~80 chars when present (사용자 2026-10-23)', () => {
    const s = clone();
    s.lineup = '오늘 밤 모인 사람들';
    expect(validateScenario(s)).toEqual([]);
    s.lineup = '가'.repeat(81);
    expect(validateScenario(s)).toContain('lineup: 1~80자');
    s.lineup = ' ';
    expect(validateScenario(s)).toContain('lineup: 1~80자');
  });

  it('each culprit case needs a weapon (범행 도구, 사용자 2026-10-23)', () => {
    const s = clone();
    s.culprits[0]!.weapon = '  ';
    expect(validateScenario(s)).toContain(`culprits.${s.culprits[0]!.roleId}.weapon: 비어 있어요`);
  });

  it('needs 1~3 culprit cases and at least two clues pointing to each culprit', () => {
    const s = clone();
    s.clues = s.clues.filter((c) => c.id !== 'cup');
    expect(validateScenario(s)).toContain('culprits.butler: 범인을 가리키는 단서가 2개 이상 필요해요 (지금 1개)');
    const none = clone();
    none.culprits = [];
    expect(validateScenario(none)).toContain('culprits: 범인 후보는 1~3명');
    const four = clone();
    four.culprits = [...four.culprits, ...four.culprits];
    expect(validateScenario(four)).toContain('culprits: 범인 후보는 1~3명');
  });

  // 범인 한 명 고정 (사용자 2026-12-08 "범인은 집사가 맞아"): 사건이 하나면 판마다 그 범인
  it('accepts a single fixed culprit and always picks it', () => {
    const one = onlyButler();
    expect(validateScenario(one)).toEqual([]);
    for (let seed = 0; seed < 20; seed++) {
      const g = setupMystery(one, players(5), seed);
      expect(g.culprit).toBe('butler');
      expect(Object.keys(g.placements).sort()).toEqual(one.clues.map((c) => c.id).sort());
    }
  });

  it('player range must fit the roles: required roles ≤ min, all roles ≥ max', () => {
    const s = clone();
    s.players = { min: 3, max: 6 };
    const errs = validateScenario(s);
    expect(errs).toContain('players.min: 꼭 필요한 배역 4개보다 적어요');
    expect(errs).toContain('players.max: 배역 5개보다 많아요');
  });

  it('a goal must point to an existing clue', () => {
    const s = clone();
    s.roles[2]!.goals![0]!.clueId = 'nope';
    expect(validateScenario(s)).toContain('roles.niece.goals.g1: 없는 단서 nope');
  });
});

describe('setupMystery', () => {
  it('gives every player one role, always includes the culprit candidates, drops optional roles first', () => {
    const g = setupMystery(sampleScenario, players(4), 7);
    const roles = Object.values(g.assignment);
    expect(roles).toHaveLength(4);
    expect(new Set(roles).size).toBe(4);
    expect(roles).toEqual(expect.arrayContaining(['gardener', 'butler', 'niece', 'cook']));
    expect(roles).not.toContain('guest');
    expect(Object.values(setupMystery(sampleScenario, players(5), 7).assignment)).toContain('guest');
  });

  it('picks one culprit case and places only that case\'s clues (plus shared ones) at allowed locations', () => {
    const g = setupMystery(sampleScenario, players(5), 3);
    const caseClues = sampleScenario.clues.filter((c) => !c.cases || c.cases.includes(g.culprit));
    expect(Object.keys(g.placements).sort()).toEqual(caseClues.map((c) => c.id).sort());
    for (const c of caseClues) expect(c.locations).toContain(g.placements[c.id]);
    expect(['gardener', 'butler']).toContain(g.culprit);
  });

  it('is deterministic for a seed and varies across seeds', () => {
    expect(setupMystery(sampleScenario, players(5), 11)).toEqual(setupMystery(sampleScenario, players(5), 11));
    const culprits = new Set(Array.from({ length: 30 }, (_, i) => setupMystery(sampleScenario, players(5), i).culprit));
    expect(culprits.size).toBe(2);
    const seats = new Set(Array.from({ length: 30 }, (_, i) => setupMystery(sampleScenario, players(5), i).assignment.p1));
    expect(seats.size).toBeGreaterThan(1);
  });

  it('refuses a player count outside the story range or an invalid story', () => {
    expect(() => setupMystery(sampleScenario, players(3), 1)).toThrow(/players/);
    const bad = clone();
    bad.clues[0]!.locations = ['nowhere'];
    expect(() => setupMystery(bad, players(4), 1)).toThrow(/invalid scenario/);
  });
});
