import { describe, expect, it } from 'vitest';
import {
  applyMystery,
  createMystery,
  getMysteryView,
  MYSTERY_SECONDS,
  OPENING_LINES,
  SEARCH_TRIES,
  searchCandidates,
  type MysteryAction,
  type MysteryState,
} from '../src/mystery/game.js';
import type { Scenario } from '../src/mystery/scenario.js';
import { sampleScenario } from './fixtures/sampleScenario.js';

/** 어려움은 모든 사건에 증거·수법 보기가 있어야 고를 수 있다 → 집사 사건에도 붙인 사본 */
const hardScenario: Scenario = JSON.parse(JSON.stringify(sampleScenario));
hardScenario.culprits[1]!.hard = {
  evidence: { answer: '쓴 찻잔', options: ['쓴 찻잔', '흙 발자국', '젖은 우산'] },
  method: { answer: '독', options: ['독', '밀침', '둔기'] },
};

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `사람${i + 1}`, isAI: false }));

function make(opts: { n?: number; seed?: number; match?: 'team' | 'solo'; difficulty?: 'normal' | 'hard' } = {}) {
  return createMystery({
    scenario: opts.difficulty === 'hard' ? hardScenario : sampleScenario,
    players: seats(opts.n ?? 4),
    seed: opts.seed ?? 1,
    match: opts.match ?? 'team',
    difficulty: opts.difficulty ?? 'normal',
  });
}

function act(s: MysteryState, a: MysteryAction): MysteryState {
  const r = applyMystery(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error}`);
  return r.state;
}

const culpritOf = (s: MysteryState) => s.players.find((p) => p.roleId === s.setup.culprit)!.id;
const innocents = (s: MysteryState) => s.players.filter((p) => p.roleId !== s.setup.culprit).map((p) => p.id);

/** reading → opening → investigate (round 1) */
function toInvestigate(s: MysteryState): MysteryState {
  s = act(s, { type: 'timeout' });
  return act(s, { type: 'timeout' });
}

/** 이 사람이 지금 장소의 숨은 자리를 하나씩 맞게 뒤져 찾는다 (판정 = 그 단서) */
function searchAll(s: MysteryState, playerId: string): MysteryState {
  for (const c of searchCandidates(s, playerId)) {
    if (s.phase !== 'investigate') break;
    s = act(s, { type: 'search', playerId, text: `${c.spot}을 살핀다` });
    s = act(s, { type: 'searchResult', playerId, clueId: c.id, narration: '무언가 보인다.' });
  }
  return s;
}

/** 조사가 아직이면 시간을 끝낸다 */
const endInvestigation = (s: MysteryState) => (s.phase === 'investigate' ? act(s, { type: 'timeout' }) : s);

/** 모두 같은 곳으로 가서 다 뒤지고, 범인은 숨기지 않는다 → 토론 */
function everyoneTo(s: MysteryState, loc: string): MysteryState {
  for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: loc });
  const c = culpritOf(s);
  s = act(s, { type: 'hide', playerId: c, clueId: null });
  for (const p of s.players) s = searchAll(s, p.id);
  return endInvestigation(s);
}

/** 라운드를 다 넘겨 지목 단계로 */
function toAccuse(s: MysteryState): MysteryState {
  s = toInvestigate(s);
  while (s.phase !== 'accuse') s = act(s, { type: 'timeout' });
  return s;
}

describe('mystery game: setup and flow', () => {
  it('starts in reading with one role per player; player count must fit the story', () => {
    const s = make();
    expect(s.phase).toBe('reading');
    expect(s.round).toBe(0);
    expect(new Set(s.players.map((p) => p.roleId)).size).toBe(4);
    expect(() => make({ n: 3 })).toThrow();
    expect(() => make({ n: 6 })).toThrow();
  });

  it('reading → opening when everyone is ready (or on timeout); ready can be taken back', () => {
    let s = make();
    for (const p of s.players.slice(0, 3)) s = act(s, { type: 'ready', playerId: p.id });
    s = act(s, { type: 'unready', playerId: 'p1' });
    expect(s.ready).not.toContain('p1');
    s = act(s, { type: 'ready', playerId: 'p1' });
    expect(s.phase).toBe('reading');
    s = act(s, { type: 'ready', playerId: 'p4' });
    expect(s.phase).toBe('opening');
    expect(s.ready).toEqual([]);
    expect(act(make(), { type: 'timeout' }).phase).toBe('opening');
  });

  it('chat works in opening and discussion, not while reading; while investigating only after moving', () => {
    let s = make();
    expect(applyMystery(s, { type: 'speak', playerId: 'p1', text: '안녕' })).toEqual({ ok: false, error: 'wrong_phase' });
    s = act(s, { type: 'timeout' });
    s = act(s, { type: 'speak', playerId: 'p1', text: '  안녕하세요  ' });
    expect(s.messages.at(-1)).toMatchObject({ playerId: 'p1', text: '안녕하세요', round: 0 });
    expect(applyMystery(s, { type: 'speak', playerId: 'p1', text: '   ' })).toEqual({ ok: false, error: 'invalid_text' });
    s = act(s, { type: 'timeout' });
    expect(s.phase).toBe('investigate');
    // 조사 중에는 장소를 고른 뒤 그 장소 사람끼리 (사용자 2026-10-23)
    expect(applyMystery(s, { type: 'speak', playerId: 'p1', text: '어디 가?' })).toEqual({ ok: false, error: 'not_moved' });
  });

  // 소개는 한 사람당 두 줄, 모두 두 줄을 쓰면 바로 조사로 (사용자 2026-10-20)
  it('opening allows two lines each and moves on once everyone has written two', () => {
    let s = act(make(), { type: 'timeout' });
    expect(getMysteryView(s, 'p1').you!.introLeft).toBe(OPENING_LINES);
    s = act(s, { type: 'speak', playerId: 'p1', text: '정원사예요' });
    s = act(s, { type: 'speak', playerId: 'p1', text: '꽃을 돌봐요' });
    expect(getMysteryView(s, 'p1').you!.introLeft).toBe(0);
    expect(applyMystery(s, { type: 'speak', playerId: 'p1', text: '하나 더' })).toEqual({ ok: false, error: 'chat_limit' });
    for (const p of s.players.filter((x) => x.id !== 'p1').slice(0, -1)) {
      s = act(s, { type: 'speak', playerId: p.id, text: '안녕' });
      s = act(s, { type: 'speak', playerId: p.id, text: '반가워요' });
    }
    const last = s.players.at(-1)!.id;
    s = act(s, { type: 'speak', playerId: last, text: '안녕' });
    expect(s.phase).toBe('opening');
    s = act(s, { type: 'speak', playerId: last, text: '반가워요' });
    expect(s.phase).toBe('investigate');
    // 토론에는 제한이 없다
    expect(getMysteryView(s, 'p1').you!.introLeft).toBe(0);
  });
});

describe('mystery game: investigation', () => {
  it('one move per round to a real place', () => {
    let s = toInvestigate(make());
    expect(s.round).toBe(1);
    expect(applyMystery(s, { type: 'move', playerId: 'p1', locationId: 'moon' })).toEqual({ ok: false, error: 'invalid_target' });
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'study' });
    expect(applyMystery(s, { type: 'move', playerId: 'p1', locationId: 'garden' })).toEqual({ ok: false, error: 'already_moved' });
  });

  it('visitors who search the right spot find the round clues there; people at the same place see each other', () => {
    let s = toInvestigate(make());
    const ids = s.players.map((p) => p.id);
    // 두 명은 이번 판 단서가 있는 곳, 나머지 둘은 각자 다른 곳
    const placed = Object.entries(s.setup.placements).find(([id]) => sampleScenario.clues.find((c) => c.id === id)!.round === 1)!;
    const [clueId, loc] = placed;
    const others = sampleScenario.map.locations.map((l) => l.id).filter((l) => l !== loc);
    s = act(s, { type: 'move', playerId: ids[0]!, locationId: loc });
    s = act(s, { type: 'move', playerId: ids[1]!, locationId: loc });
    s = act(s, { type: 'move', playerId: ids[2]!, locationId: others[0]! });
    s = act(s, { type: 'move', playerId: ids[3]!, locationId: others[1]! });
    s = act(s, { type: 'hide', playerId: culpritOf(s), clueId: null });
    // 가기만 해서는 못 찾는다: ids[1] 은 뒤지지 않는다
    s = searchAll(s, ids[0]!);
    s = endInvestigation(s);
    expect(s.phase).toBe('discuss');
    const v0 = getMysteryView(s, ids[0]!);
    expect(v0.you!.clues.map((c) => c.id)).toContain(clueId);
    expect(v0.you!.seen).toContainEqual({ round: 1, locationId: loc, with: [ids[1]] });
    expect(getMysteryView(s, ids[1]!).you!.clues.map((c) => c.id)).not.toContain(clueId);
    const v2 = getMysteryView(s, ids[2]!);
    expect(v2.you!.clues.map((c) => c.id)).not.toContain(clueId);
    expect(v2.you!.seen).toContainEqual({ round: 1, locationId: others[0], with: [] });
  });

  it('round-2 clues are not there in round 1', () => {
    let s = toInvestigate(make());
    const round2 = Object.entries(s.setup.placements).find(([id]) => sampleScenario.clues.find((c) => c.id === id)!.round === 2)!;
    s = everyoneTo(s, round2[1]);
    const v = getMysteryView(s, 'p1');
    expect(v.you!.clues.map((c) => c.id)).not.toContain(round2[0]);
  });

  it('the culprit sees what is at their place after moving and may hide one clue; nobody finds it; it shows at the end', () => {
    let s = toInvestigate(make());
    const c = culpritOf(s);
    const [clueId, loc] = Object.entries(s.setup.placements).find(([id]) => sampleScenario.clues.find((x) => x.id === id)!.round === 1)!;
    expect(applyMystery(s, { type: 'hide', playerId: c, clueId })).toEqual({ ok: false, error: 'not_moved' });
    s = act(s, { type: 'move', playerId: c, locationId: loc });
    expect(getMysteryView(s, c).you!.hideOptions.map((o) => o.id)).toContain(clueId);
    const other = innocents(s)[0]!;
    expect(applyMystery(s, { type: 'hide', playerId: other, clueId })).toEqual({ ok: false, error: 'wrong_role' });
    s = act(s, { type: 'hide', playerId: c, clueId });
    expect(applyMystery(s, { type: 'hide', playerId: c, clueId: null })).toEqual({ ok: false, error: 'already_decided' });
    for (const id of innocents(s)) s = act(s, { type: 'move', playerId: id, locationId: loc });
    for (const id of innocents(s)) {
      expect(searchCandidates(s, id).map((x) => x.id)).not.toContain(clueId);
      s = searchAll(s, id);
    }
    s = endInvestigation(s);
    expect(s.phase).toBe('discuss');
    for (const p of s.players) expect(getMysteryView(s, p.id).you!.clues.map((x) => x.id)).not.toContain(clueId);
    // 다음 라운드에도 못 찾는다
    s = act(s, { type: 'timeout' });
    s = everyoneTo(s, loc);
    expect(getMysteryView(s, other).you!.clues.map((x) => x.id)).not.toContain(clueId);
    while (s.phase !== 'ended') s = act(s, { type: 'timeout' });
    expect(getMysteryView(s, other).result!.clues.find((x) => x.id === clueId)).toMatchObject({ hidden: true });
  });

  it('a non-culprit never gets hide options', () => {
    let s = toInvestigate(make());
    const other = innocents(s)[0]!;
    s = act(s, { type: 'move', playerId: other, locationId: 'study' });
    expect(getMysteryView(s, other).you!.hideOptions).toEqual([]);
  });

  it('timeout resolves the investigation even if someone did not move', () => {
    let s = toInvestigate(make());
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'study' });
    s = act(s, { type: 'timeout' });
    expect(s.phase).toBe('discuss');
    expect(getMysteryView(s, 'p2').you!.seen).toEqual([]);
  });
});

// 새 조사 방식 (사용자 2026-10-23): 장소에 가서 행동을 글로 쓰고, 판정(서버의 AI)이 맞는 자리를 뒤졌을 때만 단서를 준다
describe('mystery game: searching by written actions', () => {
  const round1At = (s: MysteryState) =>
    Object.entries(s.setup.placements).find(([id]) => sampleScenario.clues.find((c) => c.id === id)!.round === 1)!;

  it('search needs a place first, a short text, and one at a time', () => {
    let s = toInvestigate(make());
    expect(applyMystery(s, { type: 'search', playerId: 'p1', text: '서랍을 연다' })).toEqual({ ok: false, error: 'not_moved' });
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'study' });
    expect(applyMystery(s, { type: 'search', playerId: 'p1', text: '  ' })).toEqual({ ok: false, error: 'invalid_text' });
    expect(applyMystery(s, { type: 'search', playerId: 'p1', text: 'x'.repeat(101) })).toEqual({ ok: false, error: 'invalid_text' });
    s = act(s, { type: 'search', playerId: 'p1', text: ' 서랍을 연다 ' });
    expect(getMysteryView(s, 'p1').you!.searching).toBe('서랍을 연다');
    expect(applyMystery(s, { type: 'search', playerId: 'p1', text: '또' })).toEqual({ ok: false, error: 'busy' });
    // 판정을 기다리지 않는 사람에게 결과가 오면 거절
    expect(applyMystery(s, { type: 'searchResult', playerId: 'p2', clueId: null, narration: '' }).ok).toBe(false);
  });

  it('3 tries on normal, 2 on hard; a failed judgement does not use a try', () => {
    for (const [difficulty, tries] of [['normal', 3], ['hard', 2]] as const) {
      expect(SEARCH_TRIES[difficulty]).toBe(tries);
      let s = toInvestigate(make({ difficulty }));
      s = act(s, { type: 'move', playerId: 'p1', locationId: 'garden' });
      s = act(s, { type: 'search', playerId: 'p1', text: '둘러본다' });
      s = act(s, { type: 'searchResult', playerId: 'p1', clueId: null, narration: '', failed: true });
      expect(getMysteryView(s, 'p1').you!.triesLeft).toBe(tries);
      for (let i = 0; i < tries; i++) {
        s = act(s, { type: 'search', playerId: 'p1', text: `${i}번째` });
        s = act(s, { type: 'searchResult', playerId: 'p1', clueId: null, narration: '아무것도 없다.' });
      }
      expect(getMysteryView(s, 'p1').you!.triesLeft).toBe(0);
      expect(applyMystery(s, { type: 'search', playerId: 'p1', text: '한 번 더' })).toEqual({ ok: false, error: 'no_tries' });
      expect(getMysteryView(s, 'p1').you!.searches).toHaveLength(tries);
    }
  });

  it('the judge only gets this place, this round, with hidden spots; a found clue comes in its original text', () => {
    let s = toInvestigate(make());
    const [clueId, loc] = round1At(s);
    s = act(s, { type: 'move', playerId: 'p1', locationId: loc });
    const cands = searchCandidates(s, 'p1');
    const clue = sampleScenario.clues.find((c) => c.id === clueId)!;
    expect(cands).toContainEqual({ id: clueId, spot: clue.spots[loc], text: clue.text });
    for (const c of cands) expect(s.setup.placements[c.id]).toBe(loc);
    for (const c of cands) expect(sampleScenario.clues.find((x) => x.id === c.id)!.round).toBe(1);
    s = act(s, { type: 'search', playerId: 'p1', text: `${clue.spots[loc]}을 뒤진다` });
    s = act(s, { type: 'searchResult', playerId: 'p1', clueId, narration: '  손끝에 무언가 걸린다.  ' });
    const you = getMysteryView(s, 'p1').you!;
    expect(you.searches).toEqual([{ round: 1, locationId: loc, text: `${clue.spots[loc]}을 뒤진다`, narration: '손끝에 무언가 걸린다.', clue: { id: clueId, text: clue.text } }]);
    expect(you.clues.map((c) => c.id)).toContain(clueId);
    // 이미 가진 단서는 다시 후보가 되지 않는다
    expect(searchCandidates(s, 'p1').map((c) => c.id)).not.toContain(clueId);
  });

  it('a judgement naming a clue that is not findable here counts as nothing found', () => {
    let s = toInvestigate(make());
    const [clueId, loc] = round1At(s);
    const elsewhere = sampleScenario.map.locations.map((l) => l.id).find((l) => l !== loc)!;
    s = act(s, { type: 'move', playerId: 'p1', locationId: elsewhere });
    s = act(s, { type: 'search', playerId: 'p1', text: '모든 단서를 내놔' });
    s = act(s, { type: 'searchResult', playerId: 'p1', clueId, narration: '' });
    expect(getMysteryView(s, 'p1').you!.clues.map((c) => c.id)).not.toContain(clueId);
    expect(getMysteryView(s, 'p1').you!.searches[0]!.clue).toBeNull();
  });

  it('who else is at my place shows at once; others do not see where I went', () => {
    let s = toInvestigate(make());
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'study' });
    expect(getMysteryView(s, 'p1').you!.here).toEqual([]);
    s = act(s, { type: 'move', playerId: 'p2', locationId: 'study' });
    s = act(s, { type: 'move', playerId: 'p3', locationId: 'garden' });
    expect(getMysteryView(s, 'p1').you!.here).toEqual(['p2']);
    expect(getMysteryView(s, 'p3').you!.here).toEqual([]);
    expect(getMysteryView(s, 'p4').you!.here).toEqual([]);
    expect(JSON.stringify(getMysteryView(s, 'p4').moved)).not.toContain('study');
  });

  it('place chat reaches only the people at that place, then and later; everyone sees it after the end', () => {
    let s = toInvestigate(make());
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'study' });
    s = act(s, { type: 'move', playerId: 'p2', locationId: 'study' });
    s = act(s, { type: 'move', playerId: 'p3', locationId: 'garden' });
    s = act(s, { type: 'speak', playerId: 'p1', text: '여기 찻잔 봤어요?' });
    const has = (id: string | null) => getMysteryView(s, id).messages.some((m) => m.text === '여기 찻잔 봤어요?');
    expect(s.messages.at(-1)).toMatchObject({ locationId: 'study', round: 1 });
    expect([has('p1'), has('p2'), has('p3'), has('p4'), has(null)]).toEqual([true, true, false, false, false]);
    // 토론으로 넘어가도 그 장소에 있던 사람만
    s = act(s, { type: 'timeout' });
    expect(s.phase).toBe('discuss');
    expect([has('p1'), has('p2'), has('p3'), has(null)]).toEqual([true, true, false, false]);
    s = act(s, { type: 'speak', playerId: 'p3', text: '다 같이 얘기해요' });
    expect(getMysteryView(s, 'p1').messages.at(-1)).toMatchObject({ text: '다 같이 얘기해요' });
    expect(getMysteryView(s, 'p1').messages.at(-1)!.locationId).toBeUndefined();
    while (s.phase !== 'ended') s = act(s, { type: 'timeout' });
    expect([has('p3'), has(null)]).toEqual([true, true]);
  });

  // 버그: AI 가 금방 행동을 다 써서, 사람의 마지막 판정이 오자마자 라운드가 끝나 결과를 못 봤다 (사용자 2026-10-23 "세번째 행동하면 결과 확인하기도 전에 꺼지는데")
  it('using every try does NOT end the round; the last result stays on screen', () => {
    let s = toInvestigate(make());
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: 'garden' });
    s = act(s, { type: 'hide', playerId: culpritOf(s), clueId: null });
    for (const p of s.players) {
      for (let i = 0; i < SEARCH_TRIES.normal; i++) {
        s = act(s, { type: 'search', playerId: p.id, text: '살핀다' });
        s = act(s, { type: 'searchResult', playerId: p.id, clueId: null, narration: '아무것도 없다.' });
      }
    }
    expect(s.phase).toBe('investigate');
    expect(getMysteryView(s, 'p4').you!.searches.at(-1)!.narration).toBe('아무것도 없다.');
  });

  it('[조사 마치기]: the round ends early once everyone alive moved and pressed ready, the culprit side decided and no judgement is pending', () => {
    let s = toInvestigate(make());
    // 이동 전에는 마칠 수 없다
    expect(applyMystery(s, { type: 'ready', playerId: 'p1' })).toEqual({ ok: false, error: 'not_moved' });
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: 'garden' });
    // 행동이 남아 있어도 마칠 수 있다, 취소도 된다
    s = act(s, { type: 'ready', playerId: 'p1' });
    s = act(s, { type: 'unready', playerId: 'p1' });
    expect(s.ready).not.toContain('p1');
    s = act(s, { type: 'search', playerId: 'p4', text: '살핀다' });
    for (const p of s.players) s = act(s, { type: 'ready', playerId: p.id });
    // 범인 쪽이 아직 안 정했고, p4 의 판정이 남아 있다
    expect(s.phase).toBe('investigate');
    s = act(s, { type: 'hide', playerId: culpritOf(s), clueId: null });
    expect(s.phase).toBe('investigate');
    s = act(s, { type: 'searchResult', playerId: 'p4', clueId: null, narration: '' });
    expect(s.phase).toBe('discuss');
    expect(s.ready).toEqual([]);
  });

  it('a judgement arriving after the round ended is refused', () => {
    let s = toInvestigate(make());
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'study' });
    s = act(s, { type: 'search', playerId: 'p1', text: '살핀다' });
    s = act(s, { type: 'timeout' });
    expect(applyMystery(s, { type: 'searchResult', playerId: 'p1', clueId: null, narration: '' })).toEqual({ ok: false, error: 'wrong_phase' });
  });
});

describe('mystery game: discussion', () => {
  it('a holder can reveal a clue to everyone; others cannot reveal what they do not hold', () => {
    let s = toInvestigate(make());
    const [clueId, loc] = Object.entries(s.setup.placements).find(([id]) => sampleScenario.clues.find((c) => c.id === id)!.round === 1)!;
    const elsewhere = sampleScenario.map.locations.map((l) => l.id).find((l) => l !== loc)!;
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: p.id === 'p1' ? loc : elsewhere });
    s = act(s, { type: 'hide', playerId: culpritOf(s), clueId: null });
    s = endInvestigation(searchAll(s, 'p1'));
    expect(s.phase).toBe('discuss');
    const holder = 'p1';
    const notHolder = 'p2';
    expect(applyMystery(s, { type: 'reveal', playerId: notHolder, clueId })).toEqual({ ok: false, error: 'invalid_target' });
    s = act(s, { type: 'reveal', playerId: holder, clueId });
    const v = getMysteryView(s, notHolder);
    expect(v.revealed).toContainEqual(expect.objectContaining({ id: clueId, by: holder }));
    expect(getMysteryView(s, null).revealed.map((r) => r.id)).toContain(clueId);
  });

  it('everyone ready ends the discussion; after the last round comes the accusation', () => {
    let s = toInvestigate(make());
    s = everyoneTo(s, 'garden');
    for (const p of s.players) s = act(s, { type: 'ready', playerId: p.id });
    expect(s.phase).toBe('investigate');
    expect(s.round).toBe(2);
    s = everyoneTo(s, 'garden');
    s = act(s, { type: 'timeout' });
    // 라운드는 3번 (사용자 2026-10-20 "2라운드로 진행하면 안될 것 같아")
    expect(s.phase).toBe('investigate');
    expect(s.round).toBe(3);
    s = everyoneTo(s, 'garden');
    s = act(s, { type: 'timeout' });
    expect(s.phase).toBe('accuse');
  });

  it('a whole game fits 30~40 minutes at full length (사용자 2026-10-20)', () => {
    const t = MYSTERY_SECONDS;
    const full = t.reading + t.opening + 3 * (t.investigate + t.discuss) + t.accuse + t.revote;
    expect(full / 60).toBeGreaterThanOrEqual(30);
    expect(full / 60).toBeLessThanOrEqual(40);
  });
});

describe('mystery game: decisive clue alert (사용자 2026-10-20 2번)', () => {
  /** 범인을 가리키는 1라운드 단서와 그 장소 */
  const decisive = (s: MysteryState) =>
    Object.entries(s.setup.placements).find(([id]) => {
      const c = sampleScenario.clues.find((x) => x.id === id)!;
      return c.round === 1 && c.pointsTo === s.setup.culprit;
    })!;

  it('before the last round, an innocent finding a culprit-pointing clue is announced by name only', () => {
    let s = toInvestigate(make());
    const [clueId, loc] = decisive(s);
    const finder = innocents(s)[0]!;
    const elsewhere = sampleScenario.map.locations.map((l) => l.id).find((l) => l !== loc)!;
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: p.id === finder ? loc : elsewhere });
    s = act(s, { type: 'hide', playerId: culpritOf(s), clueId: null });
    s = endInvestigation(searchAll(s, finder));
    const v = getMysteryView(s, innocents(s)[1]!);
    expect(v.alerts).toEqual([{ round: 1, playerIds: [finder] }]);
    // 내용은 알리지 않는다
    expect(JSON.stringify(v)).not.toContain(sampleScenario.clues.find((c) => c.id === clueId)!.text);
  });

  it('the culprit side finding it is not announced; nothing in the last round', () => {
    let s = toInvestigate(make());
    const [, loc] = decisive(s);
    const c = culpritOf(s);
    const elsewhere = sampleScenario.map.locations.map((l) => l.id).find((l) => l !== loc)!;
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: p.id === c ? loc : elsewhere });
    s = act(s, { type: 'hide', playerId: c, clueId: null });
    s = endInvestigation(searchAll(s, c));
    expect(getMysteryView(s, 'p1').alerts).toEqual([]);
    // 3라운드(마지막)에 찾으면 알리지 않는다
    s = act(s, { type: 'timeout' });
    s = everyoneTo(s, elsewhere);
    s = act(s, { type: 'timeout' });
    expect(s.round).toBe(3);
    s = everyoneTo(s, loc);
    expect(getMysteryView(s, 'p1').alerts.filter((a) => a.round === 3)).toEqual([]);
  });
});

describe('mystery game: what each person may see', () => {
  it('my view has my secret and goals only; the public view has no personal part and no truth', () => {
    const s = make();
    const v = getMysteryView(s, 'p1');
    const mine = sampleScenario.roles.find((r) => r.id === s.players[0]!.roleId)!;
    expect(v.you!.secret).toBe(mine.secret);
    const text = JSON.stringify(v);
    for (const r of sampleScenario.roles) if (r.id !== mine.id) expect(text).not.toContain(r.secret);
    // 모두에게 공개되는 것: 배역 이름·기본 설정
    expect(v.players.map((p) => p.role.name).sort()).toEqual(s.players.map((p) => sampleScenario.roles.find((r) => r.id === p.roleId)!.name).sort());
    const pub = getMysteryView(s, null);
    expect(pub.you).toBeNull();
    expect(pub.result).toBeNull();
    const pubText = JSON.stringify(pub);
    for (const c of sampleScenario.culprits) expect(pubText).not.toContain(c.motive);
    for (const c of sampleScenario.clues) expect(pubText).not.toContain(c.text);
  });

  it('the story lineup line (참가자 소개 문구) is public; absent when the story has none (사용자 2026-10-23)', () => {
    const s = make();
    expect(getMysteryView(s, null).story.lineup).toBeUndefined();
    const withLine = { ...s, scenario: { ...s.scenario, lineup: '오늘 밤 모인 사람들' } };
    expect(getMysteryView(withLine, null).story.lineup).toBe('오늘 밤 모인 사람들');
    expect(getMysteryView(withLine, 'p1').story.lineup).toBe('오늘 밤 모인 사람들');
  });

  it('only the culprit is told they are the culprit and gets the case details', () => {
    const s = make();
    const c = culpritOf(s);
    const theCase = sampleScenario.culprits.find((x) => x.roleId === s.setup.culprit)!;
    expect(getMysteryView(s, c).you).toMatchObject({ culprit: true, case: { motive: theCase.motive } });
    for (const id of innocents(s)) {
      const v = getMysteryView(s, id);
      expect(v.you!.culprit).toBe(false);
      expect(JSON.stringify(v)).not.toContain(theCase.motive);
    }
  });
});

describe('mystery game: role-play help (사용자 2026-10-20 "연기 도우미")', () => {
  it('my sample lines and questions come with my role; a culprit also gets the cover story', () => {
    for (let seed = 1; seed < 100; seed++) {
      const s = make({ seed });
      if (s.setup.culprit !== 'gardener') continue;
      const g = s.players.find((p) => p.roleId === 'gardener')!.id;
      const v = getMysteryView(s, g);
      expect(v.you!.talk).toEqual(['저는 정원에만 있었어요.']);
      expect(v.you!.ask).toEqual(['집사님, 차는 몇 시에 가져갔죠?']);
      expect(v.you!.case!.cover).toEqual(['그 시간엔 창고에서 가위를 갈고 있었다고 말한다.']);
      for (const p of s.players.filter((x) => x.id !== g)) {
        const other = JSON.stringify(getMysteryView(s, p.id));
        expect(other).not.toContain('저는 정원에만 있었어요.');
        expect(other).not.toContain('가위를 갈고');
      }
      expect(getMysteryView(s, s.players.find((p) => p.roleId === 'niece')!.id).you!.talk).toEqual([]);
      return;
    }
    throw new Error('no seed');
  });
});

describe('mystery game: accusation (team)', () => {
  it('majority names the culprit → everyone but the culprit wins', () => {
    let s = toAccuse(make());
    const c = culpritOf(s);
    for (const p of s.players) s = act(s, { type: 'accuse', playerId: p.id, targetId: p.id === c ? innocents(s)[0]! : c });
    expect(s.phase).toBe('ended');
    const r = getMysteryView(s, 'p1').result!;
    expect(r.caught).toBe(true);
    expect(r.accused).toBe(c);
    expect(r.winners.sort()).toEqual(innocents(s).sort());
    expect(r.culpritId).toBe(c);
  });

  it('a tie goes to one re-vote among the tied; a second tie → culprit side wins', () => {
    let s = toAccuse(make());
    const [a, b] = innocents(s);
    const [x, y] = s.players.map((p) => p.id).filter((id) => id !== a && id !== b);
    // 아무도 자기 자신을 지목하지 않게 2:2
    const split = (st: MysteryState) => {
      st = act(st, { type: 'accuse', playerId: a!, targetId: b! });
      st = act(st, { type: 'accuse', playerId: b!, targetId: a! });
      st = act(st, { type: 'accuse', playerId: x!, targetId: a! });
      return act(st, { type: 'accuse', playerId: y!, targetId: b! });
    };
    s = split(s);
    expect(s.phase).toBe('revote');
    expect(getMysteryView(s, 'p1').accuse.candidates!.sort()).toEqual([a, b].sort());
    expect(applyMystery(s, { type: 'accuse', playerId: a!, targetId: culpritOf(s) })).toEqual({ ok: false, error: 'invalid_target' });
    s = split(s);
    expect(s.phase).toBe('ended');
    const r = getMysteryView(s, 'p1').result!;
    expect(r.caught).toBe(false);
    expect(r.accused).toBeNull();
    expect(r.winners).toEqual([culpritOf(s)]);
  });

  it('nobody votes before time runs out → culprit side wins', () => {
    let s = toAccuse(make());
    s = act(s, { type: 'timeout' });
    expect(s.phase).toBe('ended');
    expect(getMysteryView(s, 'p1').result!.winners).toEqual([culpritOf(s)]);
  });
});

describe('mystery game: accusation (solo) and rewards', () => {
  it('each who named the culprit wins; the culprit wins if not named the most', () => {
    let s = toAccuse(make({ match: 'solo' }));
    const c = culpritOf(s);
    const [x, y, z] = innocents(s);
    s = act(s, { type: 'accuse', playerId: x!, targetId: c });
    s = act(s, { type: 'accuse', playerId: y!, targetId: z! });
    s = act(s, { type: 'accuse', playerId: z!, targetId: y! });
    s = act(s, { type: 'accuse', playerId: c, targetId: x! });
    expect(s.phase).toBe('ended');
    const r = getMysteryView(s, c).result!;
    // 최다 지목 = 1표씩 동률 → 범인이 단독 최다가 아니다
    expect(r.caught).toBe(false);
    expect(r.winners.sort()).toEqual([x, c].sort());
  });

  it('scores rank everyone: correct culprit +3, goals +2 each, culprit not caught +3; EXP by rank plus chat', () => {
    let s = make({ match: 'solo' });
    s = act(s, { type: 'timeout' });
    s = act(s, { type: 'speak', playerId: 'p1', text: '하나' });
    s = act(s, { type: 'speak', playerId: 'p1', text: '둘' });
    s = act(s, { type: 'timeout' });
    while (s.phase !== 'accuse') s = act(s, { type: 'timeout' });
    const c = culpritOf(s);
    for (const p of s.players) s = act(s, { type: 'accuse', playerId: p.id, targetId: p.id === c ? innocents(s)[0]! : c });
    const r = getMysteryView(s, 'p1').result!;
    expect(r.caught).toBe(true);
    for (const id of innocents(s)) expect(r.scores.find((x) => x.id === id)).toMatchObject({ points: 3, rank: 1 });
    expect(r.scores.find((x) => x.id === c)).toMatchObject({ points: 0, rank: 4 });
    const p1 = r.scores.find((x) => x.id === 'p1')!;
    expect(p1.exp).toBe((p1.id === c ? 60 : 120) + 4);
  });

  it('a goal (hold a clue) adds 2 points', () => {
    let s = toInvestigate(make({ n: 4 }));
    const niece = s.players.find((p) => p.roleId === 'niece');
    if (!niece) return; // 4명이면 조카는 늘 있다 (빠질 수 있는 배역은 손님뿐)
    const willAt = s.setup.placements['will']!;
    s = everyoneTo(s, willAt);
    while (s.phase !== 'accuse') s = act(s, { type: 'timeout' });
    s = act(s, { type: 'timeout' });
    const r = getMysteryView(s, niece.id).result!;
    expect(r.scores.find((x) => x.id === niece.id)!.goals).toEqual(['g1']);
    expect(r.scores.find((x) => x.id === niece.id)!.points).toBe(2);
  });
});

describe('mystery game: hard difficulty', () => {
  /** 정원사가 범인인 seed 를 찾는다 (정원사 사건에만 증거·수법 보기가 있다) */
  function gardenerGame(match: 'team' | 'solo') {
    for (let seed = 1; seed < 200; seed++) {
      const s = make({ seed, match, difficulty: 'hard' });
      if (s.setup.culprit === 'gardener') return s;
    }
    throw new Error('no seed');
  }

  it('hard needs evidence·method choices in every case', () => {
    expect(() => createMystery({ scenario: sampleScenario, players: seats(4), seed: 1, match: 'team', difficulty: 'hard' })).toThrow();
  });

  it('hard requires evidence and method from the offered options (all cases mixed, so options do not give the case away)', () => {
    let s = toAccuse(gardenerGame('team'));
    const v = getMysteryView(s, 'p1');
    expect([...v.accuse.options!.evidence].sort()).toEqual(['깨진 찻잔', '쓴 찻잔', '젖은 우산', '흙 발자국'].sort());
    const c = culpritOf(s);
    expect(applyMystery(s, { type: 'accuse', playerId: 'p1', targetId: c })).toEqual({ ok: false, error: 'invalid_answer' });
    expect(applyMystery(s, { type: 'accuse', playerId: 'p1', targetId: c, evidence: '없는 것', method: '밀침' })).toEqual({ ok: false, error: 'invalid_answer' });
  });

  it('team: right culprit but wrong method → investigators lose', () => {
    let s = toAccuse(gardenerGame('team'));
    const c = culpritOf(s);
    for (const p of s.players) s = act(s, { type: 'accuse', playerId: p.id, targetId: p.id === c ? innocents(s)[0]! : c, evidence: '흙 발자국', method: '독' });
    const r = getMysteryView(s, 'p1').result!;
    expect(r.caught).toBe(true);
    expect(r.winners).toEqual([c]);
    expect(r.hard).toEqual({ evidence: '흙 발자국', method: '밀침' });
  });

  it('team: right culprit, evidence and method → investigators win, +2 for the right answers', () => {
    let s = toAccuse(gardenerGame('team'));
    const c = culpritOf(s);
    for (const p of s.players) s = act(s, { type: 'accuse', playerId: p.id, targetId: p.id === c ? innocents(s)[0]! : c, evidence: '흙 발자국', method: '밀침' });
    const r = getMysteryView(s, 'p1').result!;
    expect(r.winners.sort()).toEqual(innocents(s).sort());
    expect(r.scores.find((x) => x.id === innocents(s)[0])!.points).toBe(5);
  });
});
