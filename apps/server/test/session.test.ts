import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameSession } from '../src/game/GameSession.js';
import { limits, timers as defaults } from '../src/config.js';
import type { PrivateChatLine } from '../src/protocol.js';

const IDS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
const savedKeep = limits.privateChatKeep;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  limits.privateChatKeep = savedKeep;
});

function make(over: Partial<typeof defaults> = {}) {
  const t = {
    ...defaults,
    roleRevealMs: 1e9, nightMs: 100, morningMs: 1e9, discussionTurnMs: 1e9, voteMs: 1e9,
    ...over,
  };
  const delivered: { channel: string; to: string[]; line: PrivateChatLine }[] = [];
  const s = new GameSession(
    { mode: 'classic', seed: 7, players: IDS.map((id) => ({ id, name: id, isAI: false })) },
    { publish: () => {}, progress: () => {}, deliverChat: (channel, to, line) => delivered.push({ channel, to, line }) },
    t,
    new Map(),
    new Map(IDS.map((id) => [id, id])),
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
    const { s, mafia, citizens } = make({ morningMs: 10, discussionTurnMs: 10, voteMs: 1e9 });
    const [a, b] = mafia as [string, string];
    s.mafiaSay(a, 'night1');
    for (const m of mafia) s.act(m, { type: 'mafiaTarget', targetId: citizens[0]! });
    runUntil(s, 'vote');
    // the day vote executes mafia b
    for (const id of IDS) {
      const p = s.snapshot.players.find((x) => x.id === id)!;
      if (!p.alive) continue;
      s.act(id, { type: 'castVote', targetId: id === b ? a : b });
    }
    expect(s.snapshot.players.find((x) => x.id === b)!.alive).toBe(false);
    expect(phase(s)).toBe('night');

    expect(s.mafiaSay(a, 'night2')).toEqual({ ok: true });
    expect(s.chatsFor(a).mafia.map((l) => l.text)).toEqual(['night1', 'night2']);
    expect(s.chatsFor(b).mafia.map((l) => l.text)).toEqual(['night1']);
  });
});
