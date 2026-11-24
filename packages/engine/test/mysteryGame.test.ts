import { describe, expect, it } from 'vitest';
import {
  applyMystery,
  createMystery,
  getMysteryView,
  MYSTERY_MAX_ROUNDS,
  MYSTERY_ROUNDS,
  MYSTERY_SECONDS,
  OPENING_LINES,
  searchCandidates,
  ANSWER_TEXT_MAX,
  type MysteryAction,
  type MysteryAnswer,
  type MysteryState,
} from '../src/mystery/game.js';
import { sampleScenario } from './fixtures/sampleScenario.js';

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `사람${i + 1}`, isAI: false }));

function make(opts: { n?: number; seed?: number } = {}) {
  return createMystery({
    scenario: sampleScenario,
    players: seats(opts.n ?? 4),
    seed: opts.seed ?? 1,
  });
}

/** 지목 답 (사용자 2026-11-17). 정원사 사건의 정답과 뜻이 같다 */
const ANSWER: MysteryAnswer = { motive: '해고당해서 원한', means: '정원 가위', method: '가위로 위협하다 밀쳤다' };

/** 첫 지목에 답을 안 줬으면 ANSWER 를 붙인다 (범인 쪽이 내는 답은 엔진이 무시한다) */
function act(s: MysteryState, a: MysteryAction): MysteryState {
  if (a.type === 'accuse' && a.answer === undefined && s.phase === 'accuse') a = { ...a, answer: ANSWER };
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

/** 모두 같은 곳으로 가서 다 뒤진다 → 토론 */
function everyoneTo(s: MysteryState, loc: string): MysteryState {
  for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: loc });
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
  // 조사 중에는 장소를 자유롭게 옮긴다 (사용자 2026-11-19). 판정을 기다리는 동안만 못 옮긴다
  it('moves freely between real places; not while a judgement is pending', () => {
    let s = toInvestigate(make());
    expect(s.round).toBe(1);
    expect(applyMystery(s, { type: 'move', playerId: 'p1', locationId: 'moon' })).toEqual({ ok: false, error: 'invalid_target' });
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'study' });
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'garden' });
    expect(getMysteryView(s, 'p1').you!.move).toBe('garden');
    s = act(s, { type: 'search', playerId: 'p1', text: '둘러본다' });
    expect(applyMystery(s, { type: 'move', playerId: 'p1', locationId: 'study' })).toEqual({ ok: false, error: 'busy' });
    s = act(s, { type: 'searchResult', playerId: 'p1', clueId: null, narration: '' });
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'study' });
    s = act(s, { type: 'timeout' });
    // 들른 곳이 기록에 남는다. 같은 곳에 또 가도 한 줄
    expect(getMysteryView(s, 'p1').you!.seen.map((x) => x.locationId)).toEqual(['study', 'garden']);
  });

  it('visitors who search the right spot find the round clues there; people at the same place see each other', () => {
    let s = toInvestigate(make());
    const ids = s.players.map((p) => p.id);
    // 두 명은 이번 판 단서가 있는 곳, 나머지 둘은 각자 다른 곳
    const placed = Object.entries(s.setup.placements)[0]!;
    const [clueId, loc] = placed;
    const others = sampleScenario.map.locations.map((l) => l.id).filter((l) => l !== loc);
    s = act(s, { type: 'move', playerId: ids[0]!, locationId: loc });
    s = act(s, { type: 'move', playerId: ids[1]!, locationId: loc });
    s = act(s, { type: 'move', playerId: ids[2]!, locationId: others[0]! });
    s = act(s, { type: 'move', playerId: ids[3]!, locationId: others[1]! });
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
    Object.entries(s.setup.placements)[0]!;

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

  // 행동 횟수 제한 없음 (사용자 2026-11-19). 판정 실패는 기록에 남지 않는다
  it('no limit on tries; a failed judgement leaves no record', () => {
    let s = toInvestigate(make());
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'garden' });
    s = act(s, { type: 'search', playerId: 'p1', text: '둘러본다' });
    s = act(s, { type: 'searchResult', playerId: 'p1', clueId: null, narration: '', failed: true });
    expect(getMysteryView(s, 'p1').you!.searches).toHaveLength(0);
    for (let i = 0; i < 10; i++) {
      s = act(s, { type: 'search', playerId: 'p1', text: `${i}번째` });
      s = act(s, { type: 'searchResult', playerId: 'p1', clueId: null, narration: '아무것도 없다.' });
    }
    expect(getMysteryView(s, 'p1').you!.searches).toHaveLength(10);
  });

  it('the judge only gets this place, with hidden spots; a found clue comes in its original text', () => {
    let s = toInvestigate(make());
    const [clueId, loc] = round1At(s);
    s = act(s, { type: 'move', playerId: 'p1', locationId: loc });
    const cands = searchCandidates(s, 'p1');
    const clue = sampleScenario.clues.find((c) => c.id === clueId)!;
    expect(cands).toContainEqual({ id: clueId, spot: clue.spots[loc], text: clue.text });
    for (const c of cands) expect(s.setup.placements[c.id]).toBe(loc);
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
  it('searching alone does NOT end the round; the last result stays on screen', () => {
    let s = toInvestigate(make());
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: 'garden' });
    for (const p of s.players) {
      for (let i = 0; i < 3; i++) {
        s = act(s, { type: 'search', playerId: p.id, text: '살핀다' });
        s = act(s, { type: 'searchResult', playerId: p.id, clueId: null, narration: '아무것도 없다.' });
      }
    }
    expect(s.phase).toBe('investigate');
    expect(getMysteryView(s, 'p4').you!.searches.at(-1)!.narration).toBe('아무것도 없다.');
  });

  it('[토론하기]: the round ends early once everyone moved and pressed it and no judgement is pending', () => {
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
    // p4 의 판정이 남아 있다
    expect(s.phase).toBe('investigate');
    s = act(s, { type: 'searchResult', playerId: 'p4', clueId: null, narration: '' });
    expect(s.phase).toBe('discuss');
    expect(s.ready).toEqual([]);
  });

  // 단서는 하나뿐이고 복제되지 않는다 (사용자 2026-11-24 "단서나 찍은 사진은 무조건 1개여야하고 복제되지 않아야해")
  it('a clue goes to whoever finds it first; nobody else can find it after', () => {
    let s = toInvestigate(make());
    const [clueId, loc] = round1At(s);
    s = act(s, { type: 'move', playerId: 'p1', locationId: loc });
    s = act(s, { type: 'move', playerId: 'p2', locationId: loc });
    // 둘이 동시에 판정을 기다려도 먼저 온 결과만 단서를 얻는다
    s = act(s, { type: 'search', playerId: 'p1', text: '뒤진다' });
    s = act(s, { type: 'search', playerId: 'p2', text: '뒤진다' });
    s = act(s, { type: 'searchResult', playerId: 'p1', clueId, narration: '' });
    s = act(s, { type: 'searchResult', playerId: 'p2', clueId, narration: '' });
    expect(s.holder[clueId]).toBe('p1');
    expect(getMysteryView(s, 'p2').you!.clues.map((c) => c.id)).not.toContain(clueId);
    expect(searchCandidates(s, 'p2').map((c) => c.id)).not.toContain(clueId);
    expect(searchCandidates(s, 'p3')).toEqual([]);
  });

  it('place chat reaches only people there at the time: not those who left, not those who come later', () => {
    let s = toInvestigate(make());
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'study' });
    s = act(s, { type: 'move', playerId: 'p2', locationId: 'study' });
    s = act(s, { type: 'move', playerId: 'p2', locationId: 'garden' });
    s = act(s, { type: 'speak', playerId: 'p1', text: '서재에서 한 말' });
    s = act(s, { type: 'move', playerId: 'p3', locationId: 'study' });
    const has = (id: string) => getMysteryView(s, id).messages.some((m) => m.text === '서재에서 한 말');
    expect([has('p1'), has('p2'), has('p3')]).toEqual([true, false, false]);
    expect(JSON.stringify(getMysteryView(s, 'p1').messages)).not.toContain('"to"');
    s = act(s, { type: 'timeout' });
    expect([has('p1'), has('p2'), has('p3')]).toEqual([true, false, false]);
  });

  it('people met at a place are listed once each', () => {
    let s = toInvestigate(make());
    s = act(s, { type: 'move', playerId: 'p1', locationId: 'study' });
    s = act(s, { type: 'move', playerId: 'p2', locationId: 'study' });
    s = act(s, { type: 'move', playerId: 'p2', locationId: 'garden' });
    s = act(s, { type: 'move', playerId: 'p2', locationId: 'study' });
    s = act(s, { type: 'timeout' });
    expect(getMysteryView(s, 'p1').you!.seen).toEqual([{ round: 1, locationId: 'study', with: ['p2'] }]);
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
    const [clueId, loc] = Object.entries(s.setup.placements)[0]!;
    const elsewhere = sampleScenario.map.locations.map((l) => l.id).find((l) => l !== loc)!;
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: p.id === 'p1' ? loc : elsewhere });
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

  // 봉투 → 탁자 (사용자 2026-11-24): 끌어다 놓으면 공개 끝, 놓은 자리는 모두 같고 누구나 옮긴다, 다시 가져올 수 없다
  it('revealing puts the clue on the table at the dropped spot; anyone can move it; it stays there', () => {
    let s = toInvestigate(make());
    const [clueId, loc] = Object.entries(s.setup.placements)[0]!;
    const elsewhere = sampleScenario.map.locations.map((l) => l.id).find((l) => l !== loc)!;
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: p.id === 'p1' ? loc : elsewhere });
    s = endInvestigation(searchAll(s, 'p1'));
    s = act(s, { type: 'reveal', playerId: 'p1', clueId, x: 25.04, y: 140 });
    expect(s.table).toEqual([{ id: clueId, by: 'p1', x: 25, y: 100 }]);
    // 같은 자료를 또 내도 자리는 그대로, 공개 기록도 한 번
    s = act(s, { type: 'reveal', playerId: 'p1', clueId, x: 1, y: 1 });
    expect(s.table).toHaveLength(1);
    expect(s.revealed).toHaveLength(1);
    s = act(s, { type: 'place', playerId: 'p2', itemId: clueId, x: 60, y: 70 });
    for (const id of [null, 'p1', 'p3']) {
      expect(getMysteryView(s, id).table).toEqual([expect.objectContaining({ id: clueId, by: 'p1', x: 60, y: 70, kind: 'clue', round: 1, locationId: loc })]);
    }
    // 봉투 쪽(내 단서)에는 공개됨으로 남는다
    expect(getMysteryView(s, 'p1').you!.clues.find((c) => c.id === clueId)!.revealed).toBe(true);
    // 탁자에 없는 것·숫자가 아닌 자리는 옮길 수 없다
    expect(applyMystery(s, { type: 'place', playerId: 'p2', itemId: 'nope', x: 1, y: 1 })).toEqual({ ok: false, error: 'invalid_target' });
    expect(applyMystery(s, { type: 'place', playerId: 'p2', itemId: clueId, x: Number.NaN, y: 1 })).toEqual({ ok: false, error: 'invalid_target' });
  });

  it('a reveal without a spot (keyboard, bot) is placed in the next free row slot', () => {
    let s = toInvestigate(make());
    const [clueId, loc] = Object.entries(s.setup.placements)[0]!;
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: loc });
    s = endInvestigation(searchAll(s, 'p1'));
    s = act(s, { type: 'reveal', playerId: 'p1', clueId });
    expect(s.table[0]).toMatchObject({ id: clueId, x: 12, y: 16 });
  });

  it('the table can only change while discussing or accusing', () => {
    const s = toInvestigate(make());
    expect(applyMystery(s, { type: 'place', playerId: 'p1', itemId: 'x', x: 1, y: 1 })).toEqual({ ok: false, error: 'wrong_phase' });
  });

  // 사진 (사용자 2026-11-24 "단서나 찍은 사진은 무조건 1개여야하고 복제되지 않아야해")
  it('a photo is taken in the room I am in, only I have it, and it goes onto the table like a clue', () => {
    let s = toInvestigate(make());
    expect(applyMystery(s, { type: 'photo', playerId: 'p1', frame: { x: 10, y: 10, w: 20, h: 30 } })).toEqual({ ok: false, error: 'not_moved' });
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: 'garden' });
    s = act(s, { type: 'photo', playerId: 'p1', frame: { x: 90, y: -5, w: 24, h: 42.7 } });
    // 영역은 방 그림 안으로 맞춘다
    expect(s.photos).toEqual([{ id: 'photo-1', playerId: 'p1', round: 1, locationId: 'garden', frame: { x: 76, y: 0, w: 24, h: 42.7 } }]);
    expect(applyMystery(s, { type: 'photo', playerId: 'p1', frame: { x: 0, y: 0, w: 1, h: 1 } })).toEqual({ ok: false, error: 'invalid_target' });
    expect(getMysteryView(s, 'p1').you!.photos).toEqual([{ id: 'photo-1', round: 1, locationId: 'garden', frame: { x: 76, y: 0, w: 24, h: 42.7 }, revealed: false }]);
    expect(getMysteryView(s, 'p2').you!.photos).toEqual([]);
    s = endInvestigation(s);
    expect(applyMystery(s, { type: 'photo', playerId: 'p1', frame: { x: 0, y: 0, w: 20, h: 20 } })).toEqual({ ok: false, error: 'wrong_phase' });
    // 남의 사진은 낼 수 없다
    expect(applyMystery(s, { type: 'reveal', playerId: 'p2', clueId: 'photo-1' })).toEqual({ ok: false, error: 'invalid_target' });
    s = act(s, { type: 'reveal', playerId: 'p1', clueId: 'photo-1', x: 50, y: 50 });
    expect(getMysteryView(s, 'p3').table).toEqual([
      { id: 'photo-1', by: 'p1', x: 50, y: 50, kind: 'photo', round: 1, locationId: 'garden', frame: { x: 76, y: 0, w: 24, h: 42.7 } },
    ]);
    expect(getMysteryView(s, 'p1').you!.photos[0]!.revealed).toBe(true);
    // 공개된 단서 기록(엔딩·봇)에는 들어가지 않는다
    expect(s.revealed).toEqual([]);
  });

  // 2라운드 진행 (사용자 2026-11-19): 1라운드 토론은 모두 [조사하기]를 누르면 넘어가고, 마지막 토론은 방장이 고른다
  it('round 1 discussion ends when everyone is ready; the last one waits for the host', () => {
    let s = toInvestigate(make());
    expect(s.rounds).toBe(MYSTERY_ROUNDS);
    s = everyoneTo(s, 'garden');
    expect(getMysteryView(s, 'p1')).toMatchObject({ lastRound: false, canAddRound: false });
    expect(applyMystery(s, { type: 'conclude', playerId: 'p1' })).toEqual({ ok: false, error: 'not_last_round' });
    expect(applyMystery(s, { type: 'addRound', playerId: 'p1' })).toEqual({ ok: false, error: 'not_last_round' });
    for (const p of s.players) s = act(s, { type: 'ready', playerId: p.id });
    expect(s.phase).toBe('investigate');
    expect(s.round).toBe(2);
    s = everyoneTo(s, 'garden');
    expect(getMysteryView(s, 'p1')).toMatchObject({ lastRound: true, canAddRound: true });
    expect(applyMystery(s, { type: 'ready', playerId: 'p1' })).toEqual({ ok: false, error: 'wrong_phase' });
    expect(act(s, { type: 'conclude', playerId: 'p1' }).phase).toBe('accuse');
    // 시간이 다 되면 [결론 내리기]와 같다
    expect(act(s, { type: 'timeout' }).phase).toBe('accuse');
  });

  it('[다음 라운드] adds one more round, up to the max', () => {
    let s = toInvestigate(make());
    while (!(s.phase === 'discuss' && s.round === s.rounds)) s = act(s, { type: 'timeout' });
    s = act(s, { type: 'addRound', playerId: 'p1' });
    expect(s).toMatchObject({ phase: 'investigate', round: 3, rounds: 3 });
    s = everyoneTo(s, 'garden');
    expect(getMysteryView(s, 'p1')).toMatchObject({ lastRound: true, canAddRound: false });
    expect(s.rounds).toBe(MYSTERY_MAX_ROUNDS);
    expect(applyMystery(s, { type: 'addRound', playerId: 'p1' })).toEqual({ ok: false, error: 'max_rounds' });
    expect(getMysteryView(s, null).story.rounds).toBe(3);
  });

  it('investigation 8 min, discussion 10 min (사용자 2026-11-19)', () => {
    expect(MYSTERY_SECONDS.investigate).toBe(480);
    expect(MYSTERY_SECONDS.discuss).toBe(600);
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

describe('mystery game: accusation', () => {
  it('everyone who named the culprit wins', () => {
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

  it('a tie names nobody → only the culprit side wins', () => {
    let s = toAccuse(make());
    const [a, b] = innocents(s);
    const [x, y] = s.players.map((p) => p.id).filter((id) => id !== a && id !== b);
    // 아무도 자기 자신을 지목하지 않게 2:2
    s = act(s, { type: 'accuse', playerId: a!, targetId: b! });
    s = act(s, { type: 'accuse', playerId: b!, targetId: a! });
    s = act(s, { type: 'accuse', playerId: x!, targetId: a! });
    s = act(s, { type: 'accuse', playerId: y!, targetId: b! });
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

describe('mystery game: winners and rewards', () => {
  it('each who named the culprit wins; the culprit wins if not named the most', () => {
    let s = toAccuse(make());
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
    let s = make();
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
    // 단서는 먼저 찾은 한 사람만 갖는다: 조카가 먼저 뒤진다
    for (const p of s.players) s = act(s, { type: 'move', playerId: p.id, locationId: willAt });
    s = endInvestigation(searchAll(s, niece.id));
    while (s.phase !== 'accuse') s = act(s, { type: 'timeout' });
    s = act(s, { type: 'timeout' });
    const r = getMysteryView(s, niece.id).result!;
    expect(r.scores.find((x) => x.id === niece.id)!.goals).toEqual(['g1']);
    expect(r.scores.find((x) => x.id === niece.id)!.points).toBe(2);
  });
});

// 범인 지목 때 동기·수단·수법을 글로 적고, 끝난 뒤 채점해 점수에만 더한다 (사용자 2026-11-17)
describe('mystery game: accuse answers', () => {
  const allRight = { motive: true, means: true, method: true };
  const allWrong = { motive: false, means: false, method: false };

  it('investigators must write motive, means and method (1~100 chars); the culprit side writes none', () => {
    const s = toAccuse(make());
    const c = culpritOf(s);
    const i = innocents(s)[0]!;
    expect(applyMystery(s, { type: 'accuse', playerId: i, targetId: c })).toEqual({ ok: false, error: 'invalid_answer' });
    expect(applyMystery(s, { type: 'accuse', playerId: i, targetId: c, answer: { ...ANSWER, means: '  ' } })).toEqual({ ok: false, error: 'invalid_answer' });
    expect(applyMystery(s, { type: 'accuse', playerId: i, targetId: c, answer: { ...ANSWER, motive: 'a'.repeat(ANSWER_TEXT_MAX + 1) } })).toEqual({ ok: false, error: 'invalid_answer' });
    const r = applyMystery(s, { type: 'accuse', playerId: c, targetId: i });
    expect(r.ok).toBe(true);
    expect(r.ok && r.state.answers[c]).toBeUndefined();
    const v = getMysteryView(act(s, { type: 'accuse', playerId: i, targetId: c }), i);
    expect(v.you!.answer).toEqual({ ...ANSWER, marks: null });
  });

  it('the result is not graded at first; grading adds +1 per right answer, only for those who named the culprit', () => {
    let s = toAccuse(make());
    const c = culpritOf(s);
    const [right, wrong, other] = innocents(s);
    s = act(s, { type: 'accuse', playerId: right!, targetId: c });
    s = act(s, { type: 'accuse', playerId: other!, targetId: c });
    s = act(s, { type: 'accuse', playerId: wrong!, targetId: other! });
    s = act(s, { type: 'accuse', playerId: c, targetId: wrong! });
    expect(s.phase).toBe('ended');
    expect(s.result!.graded).toBe(false);
    const before = (id: string) => s.result!.scores.find((x) => x.id === id)!.points;
    const p0 = { right: before(right!), wrong: before(wrong!), other: before(other!) };
    const g = act(s, { type: 'grade', marks: { [right!]: allRight, [wrong!]: allRight, [other!]: { motive: true, means: false, method: false } } });
    const after = (id: string) => g.result!.scores.find((x) => x.id === id)!;
    expect(g.result!.graded).toBe(true);
    expect(after(right!).points).toBe(p0.right + 3);
    expect(after(right!).answers).toBe(3);
    expect(after(other!).points).toBe(p0.other + 1);
    // 범인을 틀리면 답이 맞아도 점수는 없다 (맞음 표시는 보인다)
    expect(after(wrong!).points).toBe(p0.wrong);
    expect(getMysteryView(g, wrong!).you!.answer!.marks).toEqual(allRight);
    // 승패는 그대로
    expect(g.result!.winners).toEqual(s.result!.winners);
    expect(applyMystery(g, { type: 'grade', marks: {} })).toEqual({ ok: false, error: 'wrong_phase' });
  });

  it('answers never change who wins: culprit caught → investigators win even with every answer wrong', () => {
    let s = toAccuse(make());
    const c = culpritOf(s);
    for (const p of s.players) s = act(s, { type: 'accuse', playerId: p.id, targetId: p.id === c ? innocents(s)[0]! : c });
    s = act(s, { type: 'grade', marks: Object.fromEntries(innocents(s).map((id) => [id, allWrong])) });
    expect(s.result!.winners.sort()).toEqual(innocents(s).sort());
  });

  it('grade is refused before the end', () => {
    const s = toAccuse(make());
    expect(applyMystery(s, { type: 'grade', marks: {} })).toEqual({ ok: false, error: 'wrong_phase' });
  });
});
