import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ColyseusTestServer } from '@colyseus/testing/TestServer';
import type { PlayerView } from '@mafia/engine';
import { autoPlay, bootServer, FAST, join, profile, setTimers, sleep, SLOW, waitFor, type TestClient } from './helpers.js';
import { createStubBot } from '../src/ai/stubBot.js';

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
          expect(v.players.every((p) => !('role' in p))).toBe(true);
          expect(v.you?.role).toBeTruthy();
        }
      }
      // synced state: no role information at any point
      // gameResult may legitimately be "mafia" (the public winner), so leave it out of the scan
      const { gameResult: _winner, ...synced } = c.room.state.toJSON() as Record<string, unknown>;
      expect(JSON.stringify(synced)).not.toMatch(/"role"|mafia"|doctor|police/);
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

describe('server-only phase actions', () => {
  it('clients cannot skipTurn, resolveVote, resolveNight, startDiscussion or timeout', async () => {
    setTimers(SLOW);
    const { room, clients } = await lobby(5, { capacity: 5 });
    clients[0]!.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');

    const forbidden = ['timeout', 'resolveNight', 'startDiscussion', 'skipTurn', 'resolveVote'];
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
    // dead speaking is blocked by the engine (not their turn / dead actor)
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

  it('a seat that left for good stays in the game and the host moves on', async () => {
    setTimers(SLOW);
    const { room, clients } = await lobby(5, { capacity: 5 });
    const [h, b] = clients as [TestClient, TestClient];
    const bSeat = b.seatId();
    h.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    await h.room.leave();
    await waitFor(() => room.state.hostId === bSeat);
    expect(room.state.seats.length).toBe(5);
    expect((room.state.seats.toJSON() as any[]).filter((s) => !s.connected)).toHaveLength(1);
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

describe('stub bot', () => {
  it('acts only from its own view and never targets teammates or itself', () => {
    const bot = createStubBot(() => 0);
    const view = (role: 'mafia' | 'citizen', phase: PlayerView['phase']): PlayerView => ({
      viewerId: 'a',
      you: role === 'mafia' ? { role, teammates: ['b'] } : { role },
      players: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, isAI: true, alive: true })),
      phase,
      day: 1,
      currentSpeaker: 'a',
      messages: [],
      lastNightResult: null,
      lastVoteResult: null,
      result: null,
    });
    expect(bot.decide(view('mafia', 'role_reveal'))).toEqual({ type: 'ready' });
    expect(bot.decide(view('mafia', 'night'))).toEqual({ type: 'mafiaTarget', targetId: 'c' });
    expect(bot.decide(view('citizen', 'night'))).toBeNull();
    expect(bot.decide(view('citizen', 'discussion'))).toEqual({ type: 'speak', text: '...' });
    expect(bot.decide(view('citizen', 'vote'))).toEqual({ type: 'castVote', targetId: null });
  });
});
