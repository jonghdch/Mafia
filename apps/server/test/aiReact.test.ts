import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameSession } from '../src/game/GameSession.js';
import { limits, timers as defaults } from '../src/config.js';
import type { Bot, BotAction, BotContext, BotPace } from '../src/ai/stubBot.js';
import type { PlayerView } from '@mafia/engine';

// 대화에 반응하는 봇: 새 발언마다 다시 불린다 (사용자 2026-10-21)
const IDS = ['h1', 'h2', 'h3', 'a1', 'a2'];
const NAMES: Record<string, string> = { h1: '민지', h2: '하늘', h3: '준호', a1: '서린', a2: '도윤' };
const saved = { ...limits };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.assign(limits, saved);
});

interface Call {
  seat: string;
  trigger: BotContext['trigger'];
  phase: string;
  mafiaChat?: BotContext['mafiaChat'];
  line?: BotContext['line'];
}

/** 부를 때마다 기록하고, 대화 단계면 한 줄 말하는 봇 */
function talker(seat: string, calls: Call[], answer?: (v: PlayerView, ctx: BotContext) => BotAction | BotAction[] | null, pace?: BotPace): Bot {
  let n = 0;
  return {
    reactsToChat: true,
    pace,
    decide(v, ctx = { trigger: 'step' }) {
      calls.push({ seat, trigger: ctx.trigger, phase: v.phase, mafiaChat: ctx.mafiaChat, line: ctx.line });
      if (answer) return answer(v, ctx);
      if (v.phase === 'role_reveal') return { type: 'ready' };
      if (v.phase === 'free_talk' || v.phase === 'discussion') return { type: 'speak', text: `${NAMES[seat]} 말 ${++n}` };
      return null;
    },
  };
}

async function make(
  answer?: (seat: string) => ((v: PlayerView, ctx: BotContext) => BotAction | BotAction[] | null) | undefined,
  pace?: (seat: string) => BotPace | undefined,
) {
  const calls: Call[] = [];
  const delivered: { channel: string; to: string[]; text: string }[] = [];
  const bots = new Map<string, Bot>(['a1', 'a2'].map((id) => [id, talker(id, calls, answer?.(id), pace?.(id))]));
  const t = {
    ...defaults,
    roleRevealMs: 1e9, lineupMs: 0, morningMs: 1e9, voteMs: 1e9, lastWordsMs: 1e9, finalVoteMs: 1e9,
    secondMs: 1_000, // 밤 60초 · 자유발언 114초 — 충분히 길다
    aiActMs: 10, aiSpeakMs: 10, aiSpeakJitterMs: 0, aiReactMs: 100, aiReactJitterMs: 0, aiLineGapMs: 1_100, // 공개 발언 1초 간격 제한보다 길게
  };
  const s = new GameSession(
    { mode: 'classic', seed: 3, players: IDS.map((id) => ({ id, name: NAMES[id]!, isAI: id.startsWith('a') })) },
    { publish: () => {}, progress: () => {}, deliverChat: (channel, to, line) => delivered.push({ channel, to, text: line.text }) },
    t,
    bots,
    new Map(IDS.map((id) => [id, NAMES[id]!])),
  );
  s.start();
  await vi.advanceTimersByTimeAsync(20); // 봇 ready (decide 는 promise 로 끝난다)
  for (const id of IDS.filter((x) => x.startsWith('h'))) s.act(id, { type: 'ready' });
  return { s, calls, delivered, role: (id: string) => s.view(id).you!.role };
}

/** 밤을 끝내고 자유 발언까지 간다 (아무도 행동하지 않으면 밤 시간이 끝나야 하므로 직접 넘긴다) */
async function toFreeTalk(s: GameSession) {
  for (let i = 0; i < 400 && s.snapshot.phase !== 'free_talk'; i++) {
    if (s.snapshot.phase === 'morning') (s as any).apply({ type: 'startDay' });
    else await vi.advanceTimersByTimeAsync(1_000);
  }
  expect(s.snapshot.phase).toBe('free_talk');
}

describe('chat reactions', () => {
  it('a bot named in a line is asked again with trigger chat; others only by chance', async () => {
    limits.aiReactChance = 0; // 이름이 안 나오면 반응하지 않게
    limits.aiReactChanceToAi = 0;
    const { s, calls } = await make();
    await toFreeTalk(s);
    await vi.advanceTimersByTimeAsync(50); // 단계 시작 한 마디
    calls.length = 0;
    s.act('h1', { type: 'speak', text: '서린 어제 왜 조용했어?' });
    await vi.advanceTimersByTimeAsync(1_200);
    expect(calls.map((c) => [c.seat, c.trigger])).toEqual([['a1', 'chat']]);
    expect(s.snapshot.messages.at(-1)).toMatchObject({ playerId: 'a1', text: '서린 말 2' });
  });

  it('with chance 1 every other bot reacts, but each stops at aiLinesPerStep lines', async () => {
    limits.aiReactChance = 1;
    limits.aiReactChanceToAi = 1;
    limits.aiLinesPerStep = 3;
    const { s } = await make();
    await toFreeTalk(s);
    s.act('h1', { type: 'speak', text: '다들 어떻게 생각해?' });
    // 봇끼리 서로 반응하며 이어 가지만 상한에서 멈춘다
    for (let i = 0; i < 50; i++) await vi.advanceTimersByTimeAsync(200);
    const byBot = (id: string) => s.snapshot.messages.filter((m) => m.playerId === id).length;
    expect(byBot('a1')).toBe(3);
    expect(byBot('a2')).toBe(3);
  });

  it('does not ask a bot again while its call is still running', async () => {
    limits.aiReactChance = 1;
    limits.aiReactChanceToAi = 0;
    let release!: () => void;
    const slow = new Promise<null>((r) => (release = () => r(null)));
    const { s, calls } = await make((seat) => (seat === 'a1' ? (v: PlayerView) => (v.phase === 'role_reveal' ? { type: 'ready' } : v.phase === 'free_talk' ? slow : null) : undefined) as never);
    await toFreeTalk(s);
    await vi.advanceTimersByTimeAsync(50); // a1 step call hangs
    const before = calls.filter((c) => c.seat === 'a1').length;
    s.act('h1', { type: 'speak', text: '서린?' });
    vi.advanceTimersByTime(1_100);
    s.act('h2', { type: 'speak', text: '서린 대답해' });
    await vi.advanceTimersByTimeAsync(300);
    expect(calls.filter((c) => c.seat === 'a1').length).toBe(before);
    release();
  });

  it('a step change drops reactions that were still waiting', async () => {
    limits.aiReactChance = 1;
    const { s, calls } = await make();
    await toFreeTalk(s);
    await vi.advanceTimersByTimeAsync(50);
    calls.length = 0;
    s.act('h1', { type: 'speak', text: '서린 도윤 둘 다 수상해' });
    (s as any).apply({ type: 'endChat' }); // 반응 전에 토론으로 넘어간다
    await vi.advanceTimersByTimeAsync(150);
    expect(calls.filter((c) => c.trigger === 'chat')).toHaveLength(0);
  });

  it('asks a quiet bot to look at the room again without waiting for a new chat line', async () => {
    const { s, calls } = await make();
    await toFreeTalk(s);
    await vi.advanceTimersByTimeAsync(50); // 단계 시작 판단
    calls.length = 0;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(calls.some((c) => c.trigger === 'pulse')).toBe(true);
  });
});

describe('mafia chat between bots and people', () => {
  it('a bot line goes to the mafia channel; a teammate line wakes the mafia bot with the night chat', async () => {
    // 시드 3에서 마피아가 누구든, 봇이 마피아면 밤마다 한 줄 보내게
    const { s, calls, delivered, role } = await make(() => (v, ctx) => {
      if (v.phase === 'role_reveal') return { type: 'ready' };
      if (v.phase === 'night' && v.you?.role === 'mafia' && ctx.trigger === 'step') return { type: 'mafiaChat', text: '하늘 치자' };
      return null;
    });
    await vi.advanceTimersByTimeAsync(50);
    const mafiaBots = ['a1', 'a2'].filter((id) => role(id) === 'mafia');
    const mafiaHumans = IDS.filter((id) => id.startsWith('h') && role(id) === 'mafia');
    expect(mafiaBots.length + mafiaHumans.length).toBeGreaterThan(0);
    if (mafiaBots.length > 0) expect(delivered.some((d) => d.channel === 'mafia' && d.text === '하늘 치자')).toBe(true);
    if (mafiaBots.length > 0 && mafiaHumans.length > 0) {
      calls.length = 0;
      s.mafiaSay(mafiaHumans[0]!, '준호로 가자');
      await vi.advanceTimersByTimeAsync(50);
      const woke = calls.find((c) => c.trigger === 'mafiaChat');
      expect(woke?.mafiaChat?.map((m) => m.text)).toContain('준호로 가자');
    }
  });
});

// 클론마다 자기 성향으로 참여한다 (사용자 2026-10-21 "ai 플레이어 각각 참여하게")
describe('each bot joins at its own pace', () => {
  const quiet: BotPace = { reactChance: 0, reactChanceToAi: 0, linesPerStep: 1, readMs: [300, 300], typeMsPerChar: 0 };
  const chatty: BotPace = { reactChance: 1, reactChanceToAi: 0, linesPerStep: 5, readMs: [100, 100], typeMsPerChar: 0 };

  it('a quiet bot ignores lines not aimed at it; a chatty one answers; both get the line that woke them', async () => {
    const { s, calls } = await make(undefined, (id) => (id === 'a1' ? quiet : chatty));
    await toFreeTalk(s);
    await vi.advanceTimersByTimeAsync(50);
    calls.length = 0;
    s.act('h1', { type: 'speak', text: '다들 누구 의심해?' });
    await vi.advanceTimersByTimeAsync(1_500);
    expect(calls.filter((c) => c.trigger === 'chat').map((c) => c.seat)).toEqual(['a2']);
    expect(calls.find((c) => c.trigger === 'chat')!.line).toEqual({ from: '민지', text: '다들 누구 의심해?', toMe: false });
    // 이름이 불리면 과묵한 봇도 대답한다 (자기 줄 수를 다 써도 대답은 2줄까지 더)
    s.act('h2', { type: 'speak', text: '서린 너는?' });
    await vi.advanceTimersByTimeAsync(1_500);
    const quietCalls = calls.filter((c) => c.seat === 'a1' && c.trigger === 'chat');
    expect(quietCalls.map((c) => c.line)).toEqual([{ from: '하늘', text: '서린 너는?', toMe: true }]);
  });

  it('waits typing time for the length of its line before posting', async () => {
    const typist: BotPace = { ...chatty, typeMsPerChar: 1_000 };
    const { s } = await make((id) => (id === 'a1' ? (v) => (v.phase === 'role_reveal' ? { type: 'ready' } : v.phase === 'free_talk' ? { type: 'speak', text: '세글자' } : null) : (v) => (v.phase === 'role_reveal' ? { type: 'ready' } : null)), (id) => (id === 'a1' ? typist : quiet));
    await toFreeTalk(s);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(s.snapshot.messages.filter((m) => m.playerId === 'a1')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(s.snapshot.messages.filter((m) => m.playerId === 'a1').map((m) => m.text)).toEqual(['세글자']);
  });

  it('a bot named while it is still thinking answers that line afterwards', async () => {
    let release!: () => void;
    let first = true;
    const { s, calls } = await make(
      (id) =>
        id === 'a1'
          ? (v, ctx) => {
              if (v.phase === 'role_reveal') return { type: 'ready' };
              if (v.phase !== 'free_talk') return null;
              if (first) {
                first = false;
                return new Promise((r) => (release = () => r(null))) as never;
              }
              return ctx.line ? { type: 'speak', text: `${ctx.line.from}에게 대답` } : null;
            }
          : (v) => (v.phase === 'role_reveal' ? { type: 'ready' } : null),
      (id) => (id === 'a1' ? chatty : quiet),
    );
    await toFreeTalk(s);
    await vi.advanceTimersByTimeAsync(50); // a1 은 단계 시작 판단 중 (안 끝남)
    s.act('h1', { type: 'speak', text: '서린 대답 좀' });
    await vi.advanceTimersByTimeAsync(500);
    expect(calls.filter((c) => c.seat === 'a1' && c.trigger === 'chat')).toHaveLength(0); // 겹쳐 부르지 않는다
    release();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(calls.filter((c) => c.seat === 'a1' && c.trigger === 'chat').map((c) => c.line?.text)).toEqual(['서린 대답 좀']);
    expect(s.snapshot.messages.at(-1)).toMatchObject({ playerId: 'a1', text: '민지에게 대답' });
  });
});
