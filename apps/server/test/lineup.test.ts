import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameSession } from '../src/game/GameSession.js';
import { MysterySession } from '../src/game/MysterySession.js';
import { timers as defaults } from '../src/config.js';
import { getScenario } from '../src/mystery/scenarios.js';

// 참가자 소개: 직업 확인(대본 읽기)이 끝나면 lineupMs 동안 참가자를 보여 주고 첫 밤(오프닝)으로 (사용자 2026-10-23)

const LINEUP = 1_000;
type Progress = { phase: string; deadline: number; serverNow: number };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('lineup: mafia', () => {
  const IDS = ['p1', 'p2', 'p3', 'p4', 'p5'];
  function make(over: Partial<typeof defaults> = {}) {
    const progress: Progress[] = [];
    const s = new GameSession(
      { mode: 'classic', seed: 7, players: IDS.map((id) => ({ id, name: id, isAI: false })) },
      { publish: () => {}, progress: (p) => progress.push(p), deliverChat: () => {} },
      { ...defaults, lineupMs: LINEUP, roleRevealMs: 1e9, secondMs: 1_000, ...over },
      new Map(),
      new Map(IDS.map((id) => [id, id])),
    );
    s.start();
    return { s, progress };
  }

  it('the default is 20 seconds (사용자 2026-10-23)', () => {
    expect(defaults.lineupMs).toBe(20_000);
  });

  it('everyone ready → lineup for lineupMs (actions refused), then the first night starts', () => {
    const { s, progress } = make();
    for (const id of IDS) expect(s.act(id, { type: 'ready' })).toEqual({ ok: true });
    expect(s.inLineup).toBe(true);
    expect(s.snapshot.phase).toBe('role_reveal'); // 엔진은 아직 넘기지 않는다
    const last = progress.at(-1)!;
    expect(last.phase).toBe('lineup');
    expect(last.deadline - last.serverNow).toBe(LINEUP);
    expect(s.act('p1', { type: 'unready' })).toEqual({ ok: false, code: 'wrong_phase' });
    expect(s.act('p1', { type: 'speak', text: '안녕' })).toEqual({ ok: false, code: 'wrong_phase' });
    vi.advanceTimersByTime(LINEUP - 1);
    expect(s.snapshot.phase).toBe('role_reveal');
    vi.advanceTimersByTime(1);
    expect(s.inLineup).toBe(false);
    expect(s.snapshot.phase).toBe('night');
    expect(progress.at(-1)!.phase).toBe('night');
    s.dispose();
  });

  it('also after the role step times out', () => {
    const { s, progress } = make({ roleRevealMs: 500 });
    s.act('p1', { type: 'ready' });
    vi.advanceTimersByTime(500);
    expect(s.inLineup).toBe(true);
    expect(progress.at(-1)!.phase).toBe('lineup');
    vi.advanceTimersByTime(LINEUP);
    expect(s.snapshot.phase).toBe('night');
    s.dispose();
  });

  it('lineupMs 0 skips it', () => {
    const { s } = make({ lineupMs: 0 });
    for (const id of IDS) s.act(id, { type: 'ready' });
    expect(s.inLineup).toBe(false);
    expect(s.snapshot.phase).toBe('night');
    s.dispose();
  });
});

describe('lineup: murder mystery', () => {
  const scenario = getScenario('test-mansion')!;
  const players = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, isAI: false }));
  function make(over: Partial<typeof defaults> = {}) {
    const progress: Progress[] = [];
    const s = new MysterySession(
      { scenario, players, seed: 7, match: 'team', difficulty: 'normal' },
      { publish: () => {}, progress: (p) => progress.push(p), notify: () => {} },
      { ...defaults, lineupMs: LINEUP, secondMs: 60_000, ...over },
      new Map(),
    );
    s.start();
    return { s, progress };
  }

  it('everyone ready → lineup (actions refused), then the opening starts', () => {
    const { s, progress } = make();
    for (const p of players) expect(s.act(p.id, { type: 'ready' })).toEqual({ ok: true });
    expect(s.inLineup).toBe(true);
    expect(s.snapshot.phase).toBe('reading');
    const last = progress.at(-1)!;
    expect(last.phase).toBe('lineup');
    expect(last.deadline - last.serverNow).toBe(LINEUP);
    expect(s.act('a', { type: 'unready' })).toEqual({ ok: false, code: 'wrong_phase' });
    expect(s.act('a', { type: 'speak', text: '안녕' })).toEqual({ ok: false, code: 'wrong_phase' });
    vi.advanceTimersByTime(LINEUP);
    expect(s.inLineup).toBe(false);
    expect(s.snapshot.phase).toBe('opening');
    expect(progress.at(-1)!.phase).toBe('opening');
    s.dispose();
  });

  it('also after the reading time runs out', () => {
    const { s, progress } = make({ secondMs: 1 });
    vi.advanceTimersByTime(1_000); // 대본 읽기 시간(초) × 1ms
    expect(s.inLineup).toBe(true);
    expect(progress.at(-1)!.phase).toBe('lineup');
    const at = progress.length;
    vi.advanceTimersByTime(LINEUP);
    // 1초 = 1ms 라 오프닝도 금방 지나간다. 소개 다음 단계가 오프닝이었는지만 본다
    expect(progress[at]!.phase).toBe('opening');
    s.dispose();
  });
});
