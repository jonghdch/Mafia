import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ColyseusTestServer } from '@colyseus/testing/TestServer';
import type { PlayerView } from '@mafia/engine';
import { autoPlay, bootServer, FAST, join, profile, setTimers, sleep, SLOW, waitFor, type TestClient } from './helpers.js';
import { createStubBot, type BotAction } from '../src/ai/stubBot.js';

let ts: ColyseusTestServer;
beforeAll(async () => {
  ts = await bootServer();
});
afterEach(async () => {
  await ts.cleanup();
});
afterAll(async () => {
  await ts.shutdown();
});

const base = { name: '게임방', visibility: 'public', mode: 'basic', theme: 'fog-village', capacity: 7 };

async function lobby(humans: number, over: Record<string, unknown> = {}) {
  const opts = { ...base, ...over };
  const room: any = await ts.createRoom('mafia', opts);
  const clients: TestClient[] = [];
  for (let i = 0; i < humans; i++) clients.push(await join(ts, room.roomId, { ...opts, ...profile(`플레이어${i}`) }));
  return { room, clients, host: clients[0]! };
}

describe('full game with 3 humans + 2 AI', () => {
  it('runs to ended, never leaks roles, then returns to the lobby', async () => {
    setTimers(FAST);
    const { room, clients, host } = await lobby(3, { capacity: 5 });
    host.send('setAiSeats', 2);
    await waitFor(() => room.state.seats.length === 5);
    for (const c of clients) autoPlay(c);
    host.send('start');

    await waitFor(() => room.state.phase === 'ended', 45_000, 'game end');
    expect(room.state.status).toBe('playing');
    expect(['mafia', 'citizens', 'draw']).toContain(room.state.gameResult);

    // every client got its own final view with all roles revealed and a result
    await waitFor(() => clients.every((c) => c.lastView()?.phase === 'ended'));
    for (const c of clients) {
      const final = c.lastView()!;
      expect(final.result).toBe(room.state.gameResult);
      expect(final.players.every((p) => p.role !== undefined)).toBe(true);
      expect(final.players).toHaveLength(5);
    }

    // privacy: across every message each client ever received
    for (const c of clients) {
      const me = c.seatId();
      for (const v of c.views) {
        expect(v.viewerId).toBe(me);
        if (v.phase !== 'ended') {
          // 베이직(이 방)은 처형된 사람의 직업만 바로 공개한다: 살아 있는 사람의 직업은 끝까지 안 보인다
          expect(v.players.every((p) => !('role' in p) || !p.alive)).toBe(true);
          expect(v.you?.role).toBeTruthy();
        }
      }
      // synced state: no role information at any point
      // gameResult may legitimately be "mafia" (the public winner), so leave it out of the scan
      const { gameResult: _winner, ...synced } = c.room.state.toJSON() as Record<string, unknown>;
      // 방 종류 칸(kind: "mafia")은 직업이 아니다
      expect(JSON.stringify({ ...synced, kind: undefined })).not.toMatch(/"role"|mafia"|doctor|police/);
    }
    // the same seat's role is stable and matches what the final view reveals
    for (const c of clients) {
      const final = c.lastView()!;
      const mine = final.players.find((p) => p.id === c.seatId())!.role;
      expect(c.views.every((v) => v.you?.role === mine)).toBe(true);
    }

    // host sends the room back to the lobby, seats (and AI) kept
    clients[1]!.send('backToLobby');
    await waitFor(() => clients[1]!.errors().includes('not_host'));
    host.send('backToLobby');
    await waitFor(() => room.state.phase === '');
    expect(room.state.status).toBe('full');
    expect(room.state.gameResult).toBe('');
    expect(room.state.seats.length).toBe(5);
    expect((room.state.seats.toJSON() as any[]).filter((s) => s.isAI)).toHaveLength(2);
    host.send('start');
    await waitFor(() => room.state.status === 'playing');
  });

  it('does not allow backToLobby mid game', async () => {
    setTimers(SLOW);
    const { room, host } = await lobby(1, { capacity: 5 });
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    expect(room.state.deadline).toBeGreaterThan(Date.now());
    host.send('backToLobby');
    await waitFor(() => host.errors().includes('game_not_ended'));
    // AI seats are ready at once; the human's ready moves the game on
    host.send('ready');
    // (the AI mafia may resolve the night at once when the human has no night role)
    await waitFor(() => room.state.phase !== 'role_reveal');
    host.send('chat', { text: 'x' });
    await waitFor(() => host.errors().includes('game_started'));
  });
});

describe('ready can be taken back', () => {
  it('unready before everyone is ready keeps the game in role_reveal', async () => {
    setTimers(SLOW);
    const { room, clients } = await lobby(5, { capacity: 5 });
    clients[0]!.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    clients[0]!.send('ready');
    clients[0]!.send('unready');
    await sleep(100);
    for (const x of clients.slice(1)) x.send('ready');
    await sleep(200);
    expect(room.state.phase).toBe('role_reveal');
    clients[0]!.send('ready');
    await waitFor(() => room.state.phase === 'night');
  });
});

describe('server-only phase actions', () => {
  it('clients cannot send endChat, resolveVote, resolveFinalVote, resolveNight, startDay or timeout', async () => {
    setTimers(SLOW);
    const { room, clients } = await lobby(5, { capacity: 5 });
    clients[0]!.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');

    const forbidden = ['timeout', 'resolveNight', 'startDay', 'endChat', 'resolveVote', 'resolveFinalVote', 'skipTurn', 'startDiscussion'];
    const c = clients[1]!;
    for (const t of forbidden) c.send(t);
    await waitFor(() => c.errors().length >= forbidden.length);
    expect(c.errors()).toEqual(forbidden.map(() => 'unknown_message'));
    expect(room.state.phase).toBe('role_reveal');

    // through night -> morning -> discussion -> vote by acting as the real flow would
    for (const x of clients) x.send('ready');
    await waitFor(() => room.state.phase === 'night');
    const mafia = clients.find((x) => x.lastView()!.you!.role === 'mafia')!;
    for (const t of forbidden) mafia.send(t);
    await sleep(150);
    expect(room.state.phase).toBe('night');

    // the legitimate night action resolves the night early, but only through the server
    const victim = clients.find((x) => x !== mafia)!;
    mafia.send('mafiaTarget', { targetId: victim.seatId() });
    await waitFor(() => room.state.phase === 'morning');
    // morning/discussion/vote are server-timed (60s here): clients still cannot push them
    for (const t of forbidden) clients[2]!.send(t);
    await sleep(150);
    expect(room.state.phase).toBe('morning');
  });
});

describe('private channels', () => {
  it('mafiaChat reaches only alive mafia (once per night); deadChat only the dead', async () => {
    setTimers(SLOW);
    const { room, clients } = await lobby(7, { capacity: 7 });
    clients[0]!.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    for (const x of clients) x.send('ready');
    await waitFor(() => room.state.phase === 'night');

    const byRole = (r: string) => clients.filter((x) => x.lastView()!.you!.role === r);
    const mafia = byRole('mafia');
    const citizens = byRole('citizen');
    expect(mafia).toHaveLength(2);

    mafia[0]!.send('mafiaChat', { text: '오늘은 누구?' });
    await waitFor(() => mafia[1]!.of('mafiaChat').length === 1);
    expect(mafia[0]!.of('mafiaChat')).toHaveLength(1); // echo to the sender too
    mafia[0]!.send('mafiaChat', { text: '한 번 더' });
    await waitFor(() => mafia[0]!.errors().includes('already_sent'));
    citizens[0]!.send('mafiaChat', { text: '나도 끼워줘' });
    await waitFor(() => citizens[0]!.errors().includes('wrong_role'));
    mafia[1]!.send('mafiaChat', { text: '' });
    await waitFor(() => mafia[1]!.errors().includes('invalid_text'));
    await sleep(100);
    for (const c of clients.filter((x) => !mafia.includes(x))) expect(c.of('mafiaChat')).toHaveLength(0);
    expect(mafia[1]!.of('mafiaChat')[0]).toMatchObject({ text: '오늘은 누구?', seatId: mafia[0]!.seatId() });
    // chat text is also absent from every non-mafia message stream
    for (const c of clients.filter((x) => !mafia.includes(x))) expect(JSON.stringify(c.log)).not.toContain('오늘은 누구?');

    // both mafia choose the same citizen -> the night resolves, that citizen dies
    const victim = citizens[0]!;
    for (const m of mafia) m.send('mafiaTarget', { targetId: victim.seatId() });
    await waitFor(() => room.state.phase === 'morning');
    await waitFor(() => victim.lastView()!.players.find((p) => p.id === victim.seatId())!.alive === false);

    // alive players cannot use the dead channel; the dead can, and only the dead receive it
    clients.find((x) => x !== victim)!.send('deadChat', { text: '살아있음' });
    victim.send('deadChat', { text: '억울하다' });
    await waitFor(() => victim.of('deadChat').length === 1);
    await sleep(100);
    for (const c of clients.filter((x) => x !== victim)) {
      expect(c.of('deadChat')).toHaveLength(0);
      expect(JSON.stringify(c.log)).not.toContain('억울하다');
    }
    const other = clients.find((x) => x !== victim)!;
    expect(other.errors()).toContain('not_dead');
    // dead speaking is blocked by the engine (wrong phase here, dead actor in the day)
    victim.send('speak', { text: '유령' });
    await waitFor(() => victim.errors().length >= 1);
  });
});

describe('disconnects during a game', () => {
  it('keeps the seat, lets the client reconnect and resends its view', async () => {
    setTimers(SLOW);
    const { room, clients } = await lobby(5, { capacity: 5 });
    clients[0]!.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    const c = clients[2]!;
    const seat = c.seatId();
    const before = c.views.length;
    const connected = () => (room.state.seats.toJSON() as any[]).find((s) => s.id === seat).connected;

    c.room.reconnection.maxRetries = 0; // we reconnect by hand to keep the test deterministic
    c.room.connection.close(4010);
    await waitFor(() => connected() === false, 5000, 'seat marked disconnected');
    expect(room.state.seats.length).toBe(5);
    expect(room.state.phase).toBe('role_reveal'); // game keeps going

    const again: any = await ts.sdk.reconnect(c.room.reconnectionToken);
    const got: any[] = [];
    again.onMessage('view', (v: any) => got.push(v));
    again.onMessage('privateChats', () => {});
    await waitFor(() => connected() === true, 5000, 'seat reconnected');
    await waitFor(() => got.length >= 1, 5000, 'view after reconnect');
    expect(got[0].viewerId).toBe(seat);
    expect(before).toBeGreaterThan(0);
  });

  it('a guest who left for good stays in the game as a disconnected seat', async () => {
    setTimers(SLOW);
    const { room, clients } = await lobby(5, { capacity: 5 });
    const [h, b] = clients as [TestClient, TestClient];
    h.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    await b.room.leave();
    await waitFor(() => (room.state.seats.toJSON() as any[]).some((s) => !s.connected));
    expect(room.state.hostId).toBe(h.seatId());
    expect(room.state.seats.length).toBe(5);
  });

  // 게임 중 방장 연결이 끊긴 채 재접속 시간이 지나도 사람이 남아 있으면 판은 계속된다 (사용자 2026-12-08)
  it('the host dropping mid-game for good keeps the game for the other humans', async () => {
    setTimers({ ...SLOW, reconnectSeconds: 1 });
    const { room, clients } = await lobby(3, { capacity: 5 });
    const [h, b] = clients as [TestClient, TestClient];
    h.send('setAiSeats', 2);
    await waitFor(() => room.state.seats.length === 5);
    h.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    const hostSeat = h.seatId();
    h.room.reconnection.maxRetries = 0;
    h.room.connection.close(4010);
    await waitFor(() => room.state.hostId !== hostSeat, 5000, 'host handed over');
    expect(room.state.hostId).toBe(b.seatId());
    expect(b.of('closed')).toEqual([]);
    expect(room.state.phase).toBe('role_reveal');
    expect(room.state.seats.length).toBe(5);
  });

  // 게임 중에도 방장이 나가면 방이 닫힌다 (사용자 2026-10-21)
  it('the host leaving mid-game closes the room for everyone', async () => {
    setTimers(SLOW);
    const { room, clients } = await lobby(3, { capacity: 5 });
    const [h, b] = clients as [TestClient, TestClient];
    h.send('setAiSeats', 2);
    await waitFor(() => room.state.seats.length === 5);
    h.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    const left: number[] = [];
    b.room.onLeave((code: number) => left.push(code));
    await h.room.leave();
    await waitFor(() => left.length === 1, 5000, 'guest sent out');
    expect(b.of('closed')).toEqual([{ reason: 'host_left' }]);
  });
});

describe('clock sync', () => {
  it('publishes the server clock with every deadline', async () => {
    setTimers(SLOW);
    const { room, clients } = await lobby(5, { capacity: 5 });
    const before = Date.now();
    clients[0]!.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    const seen = clients[1]!.room.state;
    await waitFor(() => seen.deadline > 0);
    expect(room.state.deadline - room.state.serverNow).toBe(SLOW.roleRevealMs);
    expect(room.state.serverNow).toBeGreaterThanOrEqual(before);
    expect(seen.serverNow).toBe(room.state.serverNow);
  });
});

describe('room time settings reach the game', () => {
  it('the night uses the host-chosen seconds', async () => {
    // AI 가 밤에 바로 움직여 일찍 끝나지 않도록 늦춘다
    setTimers({ ...SLOW, aiActMs: 60_000 });
    const { room, host } = await lobby(1, { capacity: 5, mode: 'classic' });
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('setTimes', { nightSec: 150, daySec: 420 });
    await waitFor(() => room.state.daySec === 420);
    const spans: Record<string, number> = {};
    host.room.onStateChange((st: any) => {
      if (st.deadline > 0) spans[st.phase] = st.deadline - st.serverNow;
    });
    host.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    host.send('ready');
    await waitFor(() => spans.night !== undefined, 5000, 'night span');
    expect(spans.night).toBe(150 * SLOW.secondMs);
  });
});

describe('stub bot', () => {
  const view = (over: Partial<PlayerView> & { role?: 'mafia' | 'citizen' } = {}): PlayerView => {
    const { role = 'citizen', ...rest } = over;
    return {
      viewerId: 'a',
      you: role === 'mafia' ? { role, teammates: ['b'] } : { role },
      players: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, isAI: true, alive: true })),
      mode: 'classic',
      phase: 'night',
      day: 1,
      messages: [],
      suspicion: {},
      mySuspect: null,
      nominee: null,
      lastNightResult: null,
      lastVoteResult: null,
      lastFinalVote: null,
      result: null,
      ...rest,
    };
  };
  type Decision = BotAction | BotAction[] | null;
  const list = (d: unknown) => (Array.isArray(d) ? d : d ? [d] : []) as BotAction[];

  it('acts only from its own view and never targets teammates or itself', () => {
    const bot = createStubBot(() => 0);
    expect(bot.decide(view({ role: 'mafia', phase: 'role_reveal' }))).toEqual({ type: 'ready' });
    expect(bot.decide(view({ role: 'mafia', phase: 'night' }))).toEqual({ type: 'mafiaTarget', targetId: 'c' });
    expect(bot.decide(view({ phase: 'night' }))).toBeNull();
    expect(bot.decide(view({ phase: 'vote' }))).toEqual({ type: 'castVote', targetId: null });
  });

  it('says at most one short line per chat phase, only while alive', () => {
    const lines = (phase: PlayerView['phase'], rand: () => number, mode: 'classic' | 'basic' = 'classic') =>
      list(createStubBot(rand).decide(view({ phase, mode }))).filter((a) => a.type === 'speak');
    for (const phase of ['free_talk', 'discussion'] as const) {
      expect(lines(phase, () => 0)).toHaveLength(1);
      expect(lines(phase, () => 0.99)).toHaveLength(0);
      const [line] = lines(phase, () => 0) as { text: string }[];
      expect(line!.text.length).toBeGreaterThan(0);
      expect(line!.text.length).toBeLessThanOrEqual(30);
    }
    expect(lines('discussion', () => 0, 'basic')).toHaveLength(1);
    const dead = view({ phase: 'free_talk', players: ['a', 'b'].map((id) => ({ id, name: id, isAI: true, alive: id !== 'a' })) });
    expect(createStubBot(() => 0).decide(dead)).toBeNull();
  });

  it('sets a suspicion mark in classic discussion only, never on itself or a teammate', () => {
    const bot = createStubBot(() => 0);
    const marks = (v: PlayerView) => list(bot.decide(v)).filter((a) => a.type === 'suspect');
    expect(marks(view({ phase: 'discussion' }))).toEqual([{ type: 'suspect', targetId: 'b' }]);
    expect(marks(view({ role: 'mafia', phase: 'discussion' }))).toEqual([{ type: 'suspect', targetId: 'c' }]);
    expect(marks(view({ phase: 'discussion', mode: 'basic' }))).toEqual([]);
    expect(marks(view({ phase: 'free_talk' }))).toEqual([]);
  });

  it('the nominee says one line in last words; others stay quiet; voters approve or reject in the final vote', () => {
    const bot = createStubBot(() => 0);
    expect(bot.decide(view({ phase: 'last_words', nominee: 'a' }))).toMatchObject({ type: 'speak' });
    expect(bot.decide(view({ phase: 'last_words', nominee: 'b' }))).toBeNull();
    expect(bot.decide(view({ phase: 'final_vote', nominee: 'a' }))).toBeNull();
    const yes = createStubBot(() => 0).decide(view({ phase: 'final_vote', nominee: 'b' }));
    const no = createStubBot(() => 0.99).decide(view({ phase: 'final_vote', nominee: 'b' }));
    expect(yes).toMatchObject({ type: 'finalVote' });
    expect(no).toMatchObject({ type: 'finalVote' });
    expect((yes as Exclude<Decision, unknown[]>)).not.toEqual(no);
    // a mafia never convicts a teammate
    expect(createStubBot(() => 0).decide(view({ role: 'mafia', phase: 'final_vote', nominee: 'b' }))).toEqual({ type: 'finalVote', approve: false });
  });
});

describe('client messages for the new day', () => {
  it('suspect and finalVote are validated before they reach the engine', async () => {
    setTimers(SLOW);
    const { room, clients } = await lobby(5, { capacity: 5, mode: 'classic' });
    clients[0]!.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    const c = clients[1]!;
    c.send('finalVote', {});
    c.send('finalVote', { approve: 'yes' });
    c.send('suspect', { targetId: 5 });
    await waitFor(() => c.errors().length >= 3);
    expect(c.errors()).toEqual(['invalid_payload', 'invalid_payload', 'invalid_payload']);
    // 올바른 모양이면 엔진까지 가서 단계 오류가 난다
    c.send('finalVote', { approve: true });
    c.send('suspect', { targetId: null });
    await waitFor(() => c.errors().length >= 5);
    expect(c.errors().slice(3)).toEqual(['wrong_phase', 'wrong_phase']);
  });
});

async function fullGame(mode: 'basic' | 'classic') {
  setTimers(FAST);
  const { room, clients, host } = await lobby(2, { capacity: 5, mode });
  host.send('setAiSeats', 3);
  await waitFor(() => room.state.seats.length === 5);
  for (const c of clients) autoPlay(c);
  host.send('start');
  await waitFor(() => room.state.phase === 'ended', 60_000, 'game end');
  await waitFor(() => clients.every((c) => c.lastView()?.phase === 'ended'));
  return { room, clients };
}

describe('full games with bots reach ended', () => {
  it('basic', async () => {
    const { room, clients } = await fullGame('basic');
    const phases = new Set(clients[0]!.views.map((v) => v.phase));
    expect(phases.has('free_talk')).toBe(false);
    expect(['mafia', 'citizens', 'draw']).toContain(room.state.gameResult);
  });
  it('classic, through free_talk, discussion, vote and (when someone is nominated) the last words and final vote', async () => {
    const { room, clients } = await fullGame('classic');
    const phases = new Set(clients[0]!.views.map((v) => v.phase));
    for (const p of ['night', 'morning', 'free_talk', 'discussion', 'vote']) expect(phases.has(p as never)).toBe(true);
    expect(['mafia', 'citizens', 'draw']).toContain(room.state.gameResult);
    // 지목이 생긴 판이라면 최후의 발언은 항상 찬반 투표로 이어졌다
    const seq = clients[0]!.views.map((v) => v.phase);
    for (let i = 0; i < seq.length; i++) if (seq[i] === 'last_words') expect(seq.slice(i).includes('final_vote')).toBe(true);
    // 비밀 투표: 어떤 뷰에도 직업이 새지 않는다 (끝나기 전, 베이직이 아닌 클래식)
    for (const c of clients) for (const v of c.views) if (v.phase !== 'ended') expect(v.players.every((p) => p.role === undefined)).toBe(true);
  });
});
