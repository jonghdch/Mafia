import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameSession } from '../src/game/GameSession.js';
import { limits, timers as defaults } from '../src/config.js';
import type { PrivateChatLine } from '../src/protocol.js';
import type { RoomTimes } from '@mafia/engine';

const IDS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
const savedKeep = limits.privateChatKeep;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  limits.privateChatKeep = savedKeep;
});

function make(over: Partial<typeof defaults> = {}, mode: 'classic' | 'basic' = 'classic', times?: RoomTimes) {
  const t = {
    ...defaults,
    // 방 설정의 1초 = 1ms: 밤 60ms · 자유발언 114ms · 토론 76ms. 고정 단계는 직접 풀어 줄 때까지 안 끝난다
    roleRevealMs: 1e9, lineupMs: 0, morningMs: 1e9, voteMs: 1e9, lastWordsMs: 1e9, finalVoteMs: 1e9, secondMs: 1,
    ...over,
  };
  const delivered: { channel: string; to: string[]; line: PrivateChatLine }[] = [];
  const s = new GameSession(
    { mode, seed: 7, players: IDS.map((id) => ({ id, name: id, isAI: false })) },
    { publish: () => {}, progress: () => {}, deliverChat: (channel, to, line) => delivered.push({ channel, to, line }) },
    t,
    new Map(),
    new Map(IDS.map((id) => [id, id])),
    times,
  );
  s.start();
  for (const id of IDS) s.act(id, { type: 'ready' });
  const role = (id: string) => s.view(id).you!.role;
  const mafia = IDS.filter((id) => role(id) === 'mafia');
  const citizens = IDS.filter((id) => role(id) === 'citizen');
  return { s, delivered, mafia, citizens, role };
}

const phase = (s: GameSession) => s.snapshot.phase;
function runUntil(s: GameSession, p: string, stepMs = 10) {
  for (let i = 0; i < 2000 && phase(s) !== p; i++) vi.advanceTimersByTime(stepMs);
  expect(phase(s)).toBe(p);
}

describe('deadChat limits', () => {
  it('rate-limits a dead seat like lobby chat', () => {
    const { s, mafia, citizens } = make();
    s.mafiaSay(mafia[0]!, '습격');
    s.act(mafia[0]!, { type: 'mafiaTarget', targetId: citizens[0]! });
    s.act(mafia[1]!, { type: 'mafiaTarget', targetId: citizens[0]! });
    runUntil(s, 'morning');
    const dead = citizens[0]!;
    expect(s.deadSay(dead, '하나')).toEqual({ ok: true });
    expect(s.deadSay(dead, '둘')).toEqual({ ok: false, code: 'rate_limited' });
    vi.advanceTimersByTime(limits.chatIntervalMs);
    expect(s.deadSay(dead, '셋')).toEqual({ ok: true });
    expect(s.chatsFor(dead).dead.map((l) => l.text)).toEqual(['하나', '셋']);
  });

  it('keeps only the last N lines of deadChat', () => {
    limits.privateChatKeep = 3;
    const { s, mafia, citizens } = make();
    for (const m of mafia) s.act(m, { type: 'mafiaTarget', targetId: citizens[0]! });
    runUntil(s, 'morning');
    const dead = citizens[0]!;
    for (let i = 1; i <= 8; i++) {
      expect(s.deadSay(dead, `d${i}`)).toEqual({ ok: true });
      vi.advanceTimersByTime(limits.chatIntervalMs);
    }
    expect(s.chatsFor(dead).dead.map((l) => l.text)).toEqual(['d6', 'd7', 'd8']);
  });

  it('keeps only the last N lines of mafiaChat', () => {
    limits.privateChatKeep = 1;
    const { s, mafia } = make();
    s.mafiaSay(mafia[0]!, 'm1');
    s.mafiaSay(mafia[1]!, 'm2');
    expect(s.chatsFor(mafia[0]!).mafia.map((l) => l.text)).toEqual(['m2']);
  });
});

describe('mafia history on reconnect', () => {
  it('living mafia get all of it, a dead mafia only what was sent before death', () => {
    const { s, mafia, citizens } = make({ morningMs: 10, lastWordsMs: 10 });
    const [a, b] = mafia as [string, string];
    s.mafiaSay(a, 'night1');
    for (const m of mafia) s.act(m, { type: 'mafiaTarget', targetId: citizens[0]! });
    runUntil(s, 'vote');
    // the day vote nominates mafia b; everyone else approves after the last words
    for (const id of IDS) {
      const p = s.snapshot.players.find((x) => x.id === id)!;
      if (!p.alive) continue;
      s.act(id, { type: 'castVote', targetId: id === b ? a : b });
    }
    runUntil(s, 'final_vote');
    for (const p of s.snapshot.players) if (p.alive && p.id !== b) s.act(p.id, { type: 'finalVote', approve: true });
    expect(s.snapshot.players.find((x) => x.id === b)!.alive).toBe(false);
    expect(phase(s)).toBe('night');

    expect(s.mafiaSay(a, 'night2')).toEqual({ ok: true });
    expect(s.chatsFor(a).mafia.map((l) => l.text)).toEqual(['night1', 'night2']);
    expect(s.chatsFor(b).mafia.map((l) => l.text)).toEqual(['night1']);
  });
});

/** 한 단계씩 진행하며 (deadline - serverNow) 를 기록하는 세션: 실제 길이를 검증한다 */
function timed(mode: 'classic' | 'basic', times?: RoomTimes, over: Partial<typeof defaults> = {}) {
  const spans: Record<string, number> = {};
  const t = { ...defaults, roleRevealMs: 1e9, lineupMs: 0, ...over };
  const s = new GameSession(
    { mode, seed: 7, players: IDS.map((id) => ({ id, name: id, isAI: false })) },
    {
      publish: () => {},
      progress: (p) => {
        if (p.deadline > 0) spans[p.phase] = p.deadline - p.serverNow;
      },
      deliverChat: () => {},
    },
    t,
    new Map(),
    new Map(IDS.map((id) => [id, id])),
    times,
  );
  s.start();
  for (const id of IDS) s.act(id, { type: 'ready' });
  // 모두 시간 초과로 흘려보낸다: 투표는 기권이라 매일 밤으로 돌아간다
  for (let i = 0; i < 1000 && s.snapshot.day < 2; i++) vi.advanceTimersByTime(1000);
  return { s, spans };
}

describe('timing per mode', () => {
  it('keeps the fixed durations in config', () => {
    expect(defaults).toMatchObject({ voteMs: 30_000, lastWordsMs: 60_000, finalVoteMs: 20_000, morningMs: 6_000, roleRevealMs: 30_000, secondMs: 1_000 });
  });
  it('basic defaults: night 30s, discussion 150s + vote 30s', () => {
    const { spans } = timed('basic');
    expect(spans).toMatchObject({ night: 30_000, morning: 6_000, discussion: 150_000, vote: 30_000 });
    expect(spans).not.toHaveProperty('free_talk');
    expect(spans).not.toHaveProperty('last_words');
  });
  it('classic defaults: night 60s, free_talk 114s : discussion 76s (3:2), vote 30 / last words 60 / final vote 20', () => {
    const { spans } = timed('classic');
    expect(spans).toMatchObject({ night: 60_000, morning: 6_000, free_talk: 114_000, discussion: 76_000, vote: 30_000 });
    expect(spans.free_talk! / spans.discussion!).toBeCloseTo(1.5, 1);
  });
  it('room settings change the split; fixed phases stay fixed', () => {
    const { spans } = timed('classic', { nightSec: 90, daySec: 420 });
    expect(spans).toMatchObject({ night: 90_000, free_talk: 186_000, discussion: 124_000, vote: 30_000 });
    const b = timed('basic', { nightSec: 150, daySec: 600 });
    expect(b.spans).toMatchObject({ night: 150_000, discussion: 570_000, vote: 30_000 });
  });
  it('last words 60s and final vote 20s after a nomination', () => {
    const spans: Record<string, number> = {};
    const s = new GameSession(
      { mode: 'classic', seed: 7, players: IDS.map((id) => ({ id, name: id, isAI: false })) },
      { publish: () => {}, progress: (p) => { if (p.deadline > 0) spans[p.phase] = p.deadline - p.serverNow; }, deliverChat: () => {} },
      { ...defaults, roleRevealMs: 1e9 }, new Map(), new Map(IDS.map((id) => [id, id])),
    );
    s.start();
    for (const id of IDS) s.act(id, { type: 'ready' });
    for (let i = 0; i < 400 && phase(s) !== 'vote'; i++) vi.advanceTimersByTime(1000);
    for (const id of IDS) s.act(id, { type: 'castVote', targetId: id === 'p2' ? null : 'p2' });
    expect(phase(s)).toBe('last_words');
    expect(spans.last_words).toBe(60_000);
    vi.advanceTimersByTime(60_000);
    expect(phase(s)).toBe('final_vote');
    expect(spans.final_vote).toBe(20_000);
  });
});

describe('classic day flow', () => {
  const toPhase = (s: GameSession, p: string) => {
    for (let i = 0; i < 1000 && phase(s) !== p; i++) vi.advanceTimersByTime(1);
    expect(phase(s)).toBe(p);
  };
  const classic = (over: Partial<typeof defaults> = {}) => {
    const m = make({ morningMs: 5, ...over });
    toPhase(m.s, 'free_talk');
    return m;
  };
  const alive = (s: GameSession) => s.snapshot.players.filter((p) => p.alive).map((p) => p.id);

  it('chat phases do not end early, even when everybody has spoken', () => {
    const { s } = classic();
    // 한 사람이 1초 안에 두 번은 못 말하니, 단계마다 다른 사람이 말한다
    for (const id of IDS.slice(0, 4)) expect(s.act(id, { type: 'speak', text: `안녕 ${id}` })).toEqual({ ok: true });
    expect(phase(s)).toBe('free_talk');
    toPhase(s, 'discussion');
    for (const id of IDS.slice(4)) expect(s.act(id, { type: 'speak', text: id })).toEqual({ ok: true });
    expect(phase(s)).toBe('discussion');
    toPhase(s, 'vote');
  });

  it('a seat cannot speak twice within the chat interval; a rejected speak does not start the interval', () => {
    const { s } = classic();
    expect(s.act('p1', { type: 'speak', text: '하나' })).toEqual({ ok: true });
    expect(s.act('p1', { type: 'speak', text: '둘' })).toEqual({ ok: false, code: 'rate_limited' });
    expect(s.act('p2', { type: 'speak', text: '다른 사람' })).toEqual({ ok: true });
    vi.advanceTimersByTime(limits.chatIntervalMs - 10);
    expect(s.act('p1', { type: 'speak', text: '아직' })).toEqual({ ok: false, code: 'rate_limited' });
    vi.advanceTimersByTime(10);
    // 이 사이 단계가 바뀌었을 수 있으니 거절 사유만 본다: 간격 때문은 아니다
    const r = s.act('p1', { type: 'speak', text: '이제' });
    expect(r.ok || r.code !== 'rate_limited').toBe(true);
    // 빈 글은 엔진이 거절하고, 그 거절이 간격을 시작하지 않는다
    expect(s.act('p3', { type: 'speak', text: '   ' })).toMatchObject({ ok: false });
    const after = s.act('p3', { type: 'speak', text: '정상' });
    expect(after.ok || after.code !== 'rate_limited').toBe(true);
  });

  it('suspicion marks only in discussion', () => {
    const { s } = classic();
    expect(s.act('p1', { type: 'suspect', targetId: 'p2' })).toEqual({ ok: false, code: 'wrong_phase' });
    toPhase(s, 'discussion');
    expect(s.act('p1', { type: 'suspect', targetId: 'p2' })).toEqual({ ok: true });
    expect(s.view('p3').suspicion).toEqual({ p2: 1 });
    expect(s.view('p1').mySuspect).toBe('p2');
    expect(s.act('p1', { type: 'suspect', targetId: 'p1' })).toEqual({ ok: false, code: 'invalid_target' });
  });

  it('vote resolves as soon as everyone alive voted; only the nominee speaks in last words', () => {
    const { s } = classic();
    toPhase(s, 'vote');
    for (const id of IDS.slice(0, -1)) s.act(id, { type: 'castVote', targetId: 'p7' });
    expect(phase(s)).toBe('vote'); // p7 has not voted yet
    s.act('p7', { type: 'castVote', targetId: null });
    expect(phase(s)).toBe('last_words');
    expect(s.snapshot.nominee).toBe('p7');
    expect(s.act('p1', { type: 'speak', text: '나도' })).toEqual({ ok: false, code: 'not_nominee' });
    expect(s.act('p7', { type: 'speak', text: '억울합니다' })).toEqual({ ok: true });
    // 최후의 발언은 일찍 끝나지 않는다
    expect(phase(s)).toBe('last_words');
  });

  it('final vote resolves early when all eligible voted; the nominee cannot vote', () => {
    const { s } = classic({ lastWordsMs: 5 });
    toPhase(s, 'vote');
    for (const id of IDS) s.act(id, { type: 'castVote', targetId: id === 'p7' ? null : 'p7' });
    toPhase(s, 'final_vote');
    expect(s.act('p7', { type: 'finalVote', approve: false })).toEqual({ ok: false, code: 'is_nominee' });
    const voters = IDS.filter((x) => x !== 'p7');
    for (const id of voters.slice(0, -1)) s.act(id, { type: 'finalVote', approve: false });
    expect(phase(s)).toBe('final_vote');
    s.act(voters.at(-1)!, { type: 'finalVote', approve: false });
    expect(phase(s)).toBe('night'); // 반대: 살아남음
    expect(s.snapshot.lastFinalVote).toMatchObject({ nominee: 'p7', approve: 0, reject: 6, executed: null });
    expect(alive(s)).toHaveLength(7);
  });

  it('timeouts: votes abstain, last words end, final vote abstentions spare the nominee', () => {
    const { s } = classic({ voteMs: 10, lastWordsMs: 10, finalVoteMs: 10 });
    toPhase(s, 'vote');
    s.act('p1', { type: 'castVote', targetId: 'p7' }); // 한 표면 지목: 나머지는 기권
    vi.advanceTimersByTime(10);
    expect(phase(s)).toBe('last_words');
    expect(s.snapshot.nominee).toBe('p7');
    vi.advanceTimersByTime(10);
    expect(phase(s)).toBe('final_vote');
    s.act('p2', { type: 'finalVote', approve: true }); // 7명 중 1명만 찬성
    vi.advanceTimersByTime(10);
    expect(phase(s)).toBe('night');
    expect(alive(s)).toHaveLength(7);
    expect(s.snapshot.lastFinalVote).toMatchObject({ approve: 1, reject: 0, executed: null });
  });

  it('a tie in the vote goes straight to the night, nobody nominated', () => {
    const { s } = classic({ voteMs: 10 });
    toPhase(s, 'vote');
    s.act('p1', { type: 'castVote', targetId: 'p2' });
    s.act('p2', { type: 'castVote', targetId: 'p1' });
    vi.advanceTimersByTime(10);
    expect(phase(s)).toBe('night');
    expect(s.snapshot.nominee).toBeNull();
  });
});

describe('basic day flow', () => {
  it('free discussion, then a 1-vote secret ballot executes at once and reveals the role', () => {
    const { s } = make({ morningMs: 5, voteMs: 10 }, 'basic');
    for (let i = 0; i < 1000 && phase(s) !== 'discussion'; i++) vi.advanceTimersByTime(1);
    expect(phase(s)).toBe('discussion');
    expect(s.act('p1', { type: 'suspect', targetId: 'p2' })).toEqual({ ok: false, code: 'wrong_phase' });
    for (const id of IDS) expect(s.act(id, { type: 'speak', text: id })).toEqual({ ok: true });
    for (let i = 0; i < 1000 && phase(s) !== 'vote'; i++) vi.advanceTimersByTime(1);
    expect(phase(s)).toBe('vote');
    const target = s.snapshot.players.find((p) => p.role === 'citizen')!.id;
    for (const id of IDS) s.act(id, { type: 'castVote', targetId: id === target ? null : target });
    expect(s.snapshot.players.find((p) => p.id === target)!.alive).toBe(false);
    const seen = s.view('p1').players.find((p) => p.id === target)!;
    expect(seen.role).toBe('citizen');
    expect(phase(s)).toBe('night');
  });
});
