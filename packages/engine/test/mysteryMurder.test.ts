import { describe, expect, it } from 'vitest';
import { applyMystery, createMystery, getMysteryView, searchCandidates, type MysteryAction, type MysteryState } from '../src/mystery/game.js';
import type { Scenario } from '../src/mystery/scenario.js';
import { sampleScenario } from './fixtures/sampleScenario.js';

// 머피아: 범인 쪽은 라운드마다 단서 숨기기 또는 살인 (사용자 2026-10-20). 같은 장소에 단둘일 때만 성공. 최소 6명

/** 6명까지 되게 일반 배역 하나를 더한 사본 */
const six: Scenario = JSON.parse(JSON.stringify(sampleScenario));
six.roles.push({ id: 'maid', name: '하녀', side: 'innocent', optional: true, keywords: ['앞치마'], profile: '살림을 맡는다.', secret: '편지를 훔쳐봤다.' });
six.players = { min: 4, max: 6 };

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `사람${i + 1}`, isAI: false }));
const make = (seed = 1, n = 6) => createMystery({ scenario: six, players: seats(n), seed, match: 'team', difficulty: 'normal', murder: true });

function act(s: MysteryState, a: MysteryAction): MysteryState {
  const r = applyMystery(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error}`);
  return r.state;
}
const culpritOf = (s: MysteryState) => s.players.find((p) => p.roleId === s.setup.culprit)!.id;
const innocents = (s: MysteryState) => s.players.filter((p) => p.roleId !== s.setup.culprit).map((p) => p.id);
const toInvestigate = (s: MysteryState) => act(act(s, { type: 'timeout' }), { type: 'timeout' });
const LOCS = six.map.locations.map((l) => l.id);

/** 범인과 `withCulprit` 들을 loc 에, 나머지는 다른 곳에. 수사 쪽은 자기 장소를 다 뒤진다. 조사 시간을 끝낸다 */
function place(s: MysteryState, loc: string, withCulprit: string[], killer: 'kill' | 'pass' = 'kill'): MysteryState {
  const c = culpritOf(s);
  const other = LOCS.find((l) => l !== loc)!;
  for (const p of s.players) {
    if (!p.alive) continue;
    s = act(s, { type: 'move', playerId: p.id, locationId: p.id === c || withCulprit.includes(p.id) ? loc : other });
  }
  for (const p of s.players) {
    if (!p.alive || p.id === c) continue;
    for (const x of searchCandidates(s, p.id)) {
      s = act(s, { type: 'search', playerId: p.id, text: `${x.spot}을 살핀다` });
      s = act(s, { type: 'searchResult', playerId: p.id, clueId: x.id, narration: '' });
    }
  }
  s = act(s, killer === 'kill' ? { type: 'kill', playerId: c } : { type: 'hide', playerId: c, clueId: null });
  return s.phase === 'investigate' ? act(s, { type: 'timeout' }) : s;
}

describe('머피아 setup', () => {
  it('needs at least 6 players when on', () => {
    expect(() => make(1, 5)).toThrow(/6/);
    expect(make().murder).toBe(true);
    expect(getMysteryView(make(), 'p1').murder).toBe(true);
  });

  it('kill is refused when the option is off, before moving, or for a non-culprit', () => {
    let off = toInvestigate(createMystery({ scenario: six, players: seats(6), seed: 1, match: 'team', difficulty: 'normal' }));
    const c0 = culpritOf(off);
    off = act(off, { type: 'move', playerId: c0, locationId: 'study' });
    expect(applyMystery(off, { type: 'kill', playerId: c0 })).toEqual({ ok: false, error: 'wrong_mode' });
    let s = toInvestigate(make());
    const c = culpritOf(s);
    expect(applyMystery(s, { type: 'kill', playerId: c })).toEqual({ ok: false, error: 'not_moved' });
    const x = innocents(s)[0]!;
    s = act(s, { type: 'move', playerId: x, locationId: 'study' });
    expect(applyMystery(s, { type: 'kill', playerId: x })).toEqual({ ok: false, error: 'wrong_role' });
  });

  it('the culprit sees the kill choice after moving; others never do', () => {
    let s = toInvestigate(make());
    const c = culpritOf(s);
    s = act(s, { type: 'move', playerId: c, locationId: 'study' });
    expect(getMysteryView(s, c).you!.canKill).toBe(true);
    expect(getMysteryView(s, innocents(s)[0]!).you!.canKill).toBe(false);
  });
});

describe('머피아 kill', () => {
  it('alone with one person → that person dies; their clues are revealed from the body; everyone sees where', () => {
    let s = toInvestigate(make());
    const victim = innocents(s)[0]!;
    // 이번 라운드 단서가 있는 곳에서 죽어야 시신의 단서를 확인할 수 있다
    const [clueId, loc] = Object.entries(s.setup.placements).find(([id]) => six.clues.find((c) => c.id === id)!.round === 1)!;
    s = place(s, loc, [victim]);
    expect(s.phase).toBe('discuss');
    const v = getMysteryView(s, innocents(s)[1]!);
    expect(v.players.find((p) => p.id === victim)!.alive).toBe(false);
    expect(v.deaths).toEqual([{ round: 1, playerId: victim, locationId: loc }]);
    expect(v.revealed).toContainEqual(expect.objectContaining({ id: clueId, by: victim }));
    // 누가 죽였는지는 보기에 없다
    expect(JSON.stringify(v.deaths)).not.toContain(culpritOf(s));
  });

  it('with two or more others there, or nobody, the kill fails', () => {
    let s = toInvestigate(make());
    const [a, b] = innocents(s);
    s = place(s, 'study', [a!, b!]);
    expect(s.players.every((p) => p.alive)).toBe(true);
    s = act(s, { type: 'timeout' });
    s = place(s, 'garden', []);
    expect(s.players.every((p) => p.alive)).toBe(true);
  });

  it('hiding a clue and killing are one choice per round', () => {
    let s = toInvestigate(make());
    const c = culpritOf(s);
    s = act(s, { type: 'move', playerId: c, locationId: 'study' });
    s = act(s, { type: 'kill', playerId: c });
    expect(applyMystery(s, { type: 'hide', playerId: c, clueId: null })).toEqual({ ok: false, error: 'already_decided' });
  });

  it('the dead cannot move, talk or accuse, and are not needed for ready/vote; they cannot be accused', () => {
    let s = toInvestigate(make());
    const victim = innocents(s)[0]!;
    s = place(s, 'study', [victim]);
    expect(applyMystery(s, { type: 'speak', playerId: victim, text: '억울해' })).toEqual({ ok: false, error: 'dead_actor' });
    for (const p of s.players.filter((x) => x.alive)) s = act(s, { type: 'ready', playerId: p.id });
    expect(s.phase).toBe('investigate');
    expect(applyMystery(s, { type: 'move', playerId: victim, locationId: 'study' })).toEqual({ ok: false, error: 'dead_actor' });
    s = place(s, 'garden', [], 'pass');
    s = act(s, { type: 'timeout' });
    s = place(s, 'garden', [], 'pass');
    s = act(s, { type: 'timeout' });
    expect(s.phase).toBe('accuse');
    const c = culpritOf(s);
    expect(applyMystery(s, { type: 'accuse', playerId: victim, targetId: c })).toEqual({ ok: false, error: 'dead_actor' });
    expect(applyMystery(s, { type: 'accuse', playerId: innocents(s)[1]!, targetId: victim })).toEqual({ ok: false, error: 'invalid_target' });
    for (const p of s.players.filter((x) => x.alive)) s = act(s, { type: 'accuse', playerId: p.id, targetId: p.id === c ? innocents(s)[1]! : c });
    expect(s.phase).toBe('ended');
    expect(getMysteryView(s, 'p1').result!.caught).toBe(true);
  });

  it('when one or no investigator is left alive, the culprit side wins at once', () => {
    let s = toInvestigate(make(1, 6));
    // 6명 = 범인 1 + 수사 5 (이 이야기에는 공범이 없다). 라운드마다 한 명씩 죽여도 3라운드면 수사 2명이 남는다 → 끝나지 않는다
    for (let round = 1; round <= 3; round++) {
      const victim = s.players.find((p) => p.alive && p.roleId !== s.setup.culprit)!.id;
      s = place(s, 'study', [victim]);
      if (s.phase === 'discuss') s = act(s, { type: 'timeout' });
    }
    expect(s.players.filter((p) => !p.alive)).toHaveLength(3);
    expect(s.phase).toBe('accuse');
    // 직접 확인: 수사 쪽이 1명만 남으면 바로 끝
    let t = toInvestigate(make(2, 6));
    const gone = new Set(innocents(t).slice(0, -2));
    t = { ...t, players: t.players.map((p) => (gone.has(p.id) ? { ...p, alive: false } : p)) };
    const left = t.players.filter((p) => p.alive && p.roleId !== t.setup.culprit).map((p) => p.id);
    expect(left.length).toBe(2);
    t = place(t, 'study', [left[0]!]);
    expect(t.phase).toBe('ended');
    expect(getMysteryView(t, left[1]!).result!.winners).toEqual([culpritOf(t)]);
  });
});
