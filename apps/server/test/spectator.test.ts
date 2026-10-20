import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ColyseusTestServer } from '@colyseus/testing/TestServer';
import { limits } from '../src/config.js';
import { createMemoryReplayStore } from '../src/replay/ReplayStore.js';
import { autoPlay, bootServer, FAST, join, joinError, profile, setTimers, sleep, SLOW, waitFor } from './helpers.js';

const store = createMemoryReplayStore();
let ts: ColyseusTestServer;
beforeAll(async () => {
  setTimers(FAST);
  ts = await bootServer(store);
});
afterEach(async () => {
  await ts.cleanup();
});
afterAll(async () => {
  await ts.shutdown();
});

const base = { name: '관전방', visibility: 'public', mode: 'basic', theme: 'fog-village', capacity: 5 };

async function makeRoom(over: Record<string, unknown> = {}) {
  const opts = { ...base, ...over };
  const room: any = await ts.createRoom('mafia', opts);
  const hostProfile = profile('방장');
  const host = await join(ts, room.roomId, { ...opts, ...hostProfile });
  return { room, host, opts, hostProfile };
}

const spectate = (ts_: ColyseusTestServer, roomId: string, name: string, extra: Record<string, unknown> = {}) =>
  join(ts_, roomId, { ...profile(name), spectate: true, ...extra });

const names = (room: any) => (room.state.spectators.toJSON() as { nickname: string }[]).map((s) => s.nickname);

describe('spectator join', () => {
  it('joins in the lobby without taking a seat, and a full room can still be spectated', async () => {
    const { room, host } = await makeRoom();
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    expect(room.state.status).toBe('full');
    expect(await joinError(ts, room.roomId, profile('손님'))).toBe('room_full');

    const s = await spectate(ts, room.roomId, '구경꾼');
    expect(room.state.seats.length).toBe(5);
    expect(room.state.status).toBe('full');
    expect(room.state.hostId).toBe(host.seatId());
    expect(names(room)).toEqual(['구경꾼']);
    await waitFor(() => s.of('you').length > 0);
    expect(s.of('you')[0]).toEqual({ spectator: true });
    // everyone sees the list; only id + nickname live in the synced state
    await waitFor(() => host.room.state.spectators.length === 1);
    const entry = host.room.state.spectators.toJSON()[0];
    expect(Object.keys(entry).sort()).toEqual(['id', 'nickname']);
    expect(host.of('you')[0]).toEqual({ seatId: host.seatId() });
  });

  it('refuses a spectate join once the game started (game_started)', async () => {
    const { room, host } = await makeRoom();
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => room.state.status === 'playing');
    expect(await joinError(ts, room.roomId, { ...profile('늦은구경'), spectate: true })).toBe('game_started');
    expect(room.state.spectators.length).toBe(0);
  });

  it('caps spectators at 2 (spectators_full)', async () => {
    const { room } = await makeRoom();
    expect(limits.spectatorMax).toBe(2);
    for (let i = 0; i < 2; i++) await spectate(ts, room.roomId, `구경${i}`);
    expect(room.state.spectators.length).toBe(2);
    expect(await joinError(ts, room.roomId, { ...profile('열한번째'), spectate: true })).toBe('spectators_full');
    expect(room.state.spectators.length).toBe(2);
  });

  it('private rooms need the password or invite for spectators too', async () => {
    const { room, host } = await makeRoom({ visibility: 'private', password: '1234' });
    expect(await joinError(ts, room.roomId, { ...profile('구경'), spectate: true })).toBe('wrong_password');
    expect(await joinError(ts, room.roomId, { ...profile('구경'), spectate: true, password: '0000' })).toBe('wrong_password');
    await spectate(ts, room.roomId, '구경1', { password: '1234' });
    host.send('getInviteToken');
    const { token } = await waitFor(() => host.of('inviteToken')[0]);
    await spectate(ts, room.roomId, '구경2', { inviteToken: token });
    expect(names(room).sort()).toEqual(['구경1', '구경2']);
  });

  it('a kicked profile cannot spectate; the same profile cannot join twice', async () => {
    const { room, host } = await makeRoom();
    const target = profile('쫓겨날사람');
    const guest = await join(ts, room.roomId, target);
    host.send('kick', { seatId: guest.seatId() });
    await waitFor(() => room.state.seats.length === 1);
    expect(await joinError(ts, room.roomId, { ...target, spectate: true })).toBe('kicked');

    const p = profile('구경');
    await join(ts, room.roomId, { ...p, spectate: true });
    expect(await joinError(ts, room.roomId, { ...p, spectate: true })).toBe('invalid_profile');
    expect(await joinError(ts, room.roomId, p)).toBe('invalid_profile');
  });

  it('validates the profile like players do', async () => {
    const { room } = await makeRoom();
    expect(await joinError(ts, room.roomId, { spectate: true, profileId: '', nickname: '구경', photo: null })).toBe('invalid_profile');
  });
});

describe('spectator in the lobby', () => {
  it('every lobby and game message except lobby chat is refused with `spectator`', async () => {
    const { room, host } = await makeRoom();
    host.send('chat', { text: '안녕' });
    await waitFor(() => room.state.chat.length === 1);
    const s = await spectate(ts, room.roomId, '구경꾼');
    // the lobby chat is readable through the synced state
    await waitFor(() => s.room.state.chat.length === 1);

    const types = [
      'setAiSeats', 'removeAi', 'aiPersona', 'setRoom', 'setTimes', 'kick', 'start', 'backToLobby', 'getInviteToken',
      'ready', 'unready', 'mafiaChat', 'deadChat', 'mafiaTarget', 'doctorProtect', 'policeInvestigate',
      'speak', 'suspect', 'castVote', 'finalVote',
    ];
    for (const t of types) s.send(t, { text: 'x', count: 1, seatId: host.seatId(), targetId: host.seatId(), approve: true, nightSec: 30 });
    await waitFor(() => s.errors().length >= types.length);
    expect(s.errors()).toEqual(types.map(() => 'spectator'));
    // nothing changed and no token leaked
    expect(room.state.chat.length).toBe(1);
    expect(room.state.seats.length).toBe(1);
    expect(s.of('inviteToken')).toHaveLength(0);
    expect(room.state.status).toBe('waiting');
  });

  // 대기실 채팅은 관전자도 (사용자 2026-10-21)
  it('a spectator chats in the lobby under their nickname, with the same rate limit', async () => {
    const { room } = await makeRoom();
    const s = await spectate(ts, room.roomId, '구경꾼');
    s.send('chat', { text: '구경 왔어요' });
    await waitFor(() => room.state.chat.length === 1);
    expect(room.state.chat.toJSON()[0]).toMatchObject({ nickname: '구경꾼', text: '구경 왔어요' });
    expect(room.state.chat.toJSON()[0].seatId).toMatch(/^s/);
    s.send('chat', { text: '또' });
    await waitFor(() => s.errors().includes('rate_limited'));
    expect(room.state.chat.length).toBe(1);
  });

  it('keeps the spectators list in sync on join and leave', async () => {
    const { room, host } = await makeRoom();
    const a = await spectate(ts, room.roomId, '구경가');
    const b = await spectate(ts, room.roomId, '구경나');
    await waitFor(() => host.room.state.spectators.length === 2);
    expect(names(room)).toEqual(['구경가', '구경나']);
    await a.room.leave();
    await waitFor(() => room.state.spectators.length === 1);
    expect(names(room)).toEqual(['구경나']);
    await waitFor(() => host.room.state.spectators.length === 1);
    expect(JSON.stringify(room.state.toJSON())).not.toMatch(/profileId|p-구경가-|p-구경나-/);
    await b.room.leave();
    await waitFor(() => room.state.spectators.length === 0);
  });

  it('lists the spectator count in /api/rooms', async () => {
    const { room } = await makeRoom();
    await spectate(ts, room.roomId, '구경');
    await waitFor(async () => ((await ts.http.get('/api/rooms')).data as any[])[0]?.spectators === 1);
    const item = ((await ts.http.get('/api/rooms')).data as any[])[0];
    expect(item).toMatchObject({ players: 1, spectators: 1, status: 'waiting' });
  });

  it('a spectator seat window: a dropped spectator is removed once the lobby window is over, and can reconnect before', async () => {
    const { room } = await makeRoom();
    const s = await spectate(ts, room.roomId, '구경');
    s.room.reconnection.maxRetries = 0;
    s.room.connection.close(4010);
    await sleep(100);
    expect(room.state.spectators.length).toBe(1);
    const again: any = await ts.sdk.reconnect(s.room.reconnectionToken);
    const got: any[] = [];
    again.onMessage('you', (d: any) => got.push(d));
    await waitFor(() => got.length > 0);
    expect(got[0]).toEqual({ spectator: true });
    expect(room.state.spectators.length).toBe(1);

    again.reconnection.maxRetries = 0;
    again.connection.close(4010);
    await waitFor(() => room.state.spectators.length === 0, 5000, 'spectator removed after the window');
  });

  it('a spectator leaving never closes the room', async () => {
    const { room, host } = await makeRoom();
    const spec = await spectate(ts, room.roomId, '구경');
    await spec.room.leave();
    await waitFor(() => room.state.spectators.length === 0);
    expect(room.state.hostId).toBe(host.seatId());
    expect(host.of('closed')).toEqual([]);
  });
});

describe('spectator during a game', () => {
  it('gets only public views: no roles of the living, no private channels, no replay rows', async () => {
    const { room, host, opts, hostProfile } = await makeRoom();
    const others = [await join(ts, room.roomId, { ...opts, ...profile('둘째') }), await join(ts, room.roomId, { ...opts, ...profile('셋째') })];
    const watcherProfile = profile('구경꾼');
    const watcher = await join(ts, room.roomId, { ...watcherProfile, spectate: true });
    const humans = [host, ...others];
    host.send('setAiSeats', 2);
    await waitFor(() => room.state.seats.length === 5);
    for (const c of humans) {
      autoPlay(c);
      let sent = '';
      c.room.onMessage('view', (v: any) => {
        const key = `${v.phase}|${v.day}`;
        if (v.phase === 'night' && v.you?.role === 'mafia' && sent !== key) {
          sent = key;
          c.send('mafiaChat', { text: `비밀-${v.day}` });
        }
      });
    }
    host.send('start');

    await waitFor(() => room.state.phase === 'ended', 45_000, 'game end');
    await waitFor(() => watcher.lastView()?.phase === 'ended');
    await waitFor(() => humans.every((c) => c.of('replay').length > 0));

    const views = watcher.views;
    expect(views.length).toBeGreaterThan(3);
    for (const v of views) {
      expect(v.viewerId).toBeNull();
      expect(v.you).toBeNull();
      expect(v.mySuspect).toBeNull();
      if (v.phase !== 'ended') expect(v.players.every((p) => !('role' in p) || !p.alive)).toBe(true);
    }
    const final = watcher.lastView()!;
    expect(final.players.every((p) => p.role !== undefined)).toBe(true);
    expect(final.result).toBe(room.state.gameResult);

    // no private channel, invite token or replay number ever reached the spectator
    for (const t of ['mafiaChat', 'deadChat', 'privateChats', 'inviteToken', 'replay', 'kicked']) expect(watcher.of(t)).toEqual([]);
    expect(JSON.stringify(watcher.log)).not.toContain('비밀-');
    // players did get theirs (the replay row exists for them), the spectator is not a participant
    expect(store.list(hostProfile.profileId, { limit: 20 })).toHaveLength(1);
    expect(store.list(watcherProfile.profileId, { limit: 20 })).toEqual([]);

    // game actions stay refused during the game
    watcher.send('speak', { text: '끼어들기' });
    watcher.send('mafiaChat', { text: '끼어들기' });
    watcher.send('deadChat', { text: '끼어들기' });
    await waitFor(() => watcher.errors().length >= 3);
    expect(watcher.errors()).toEqual(['spectator', 'spectator', 'spectator']);
  });

  it('gets the current public view again on reconnect mid-game, and cannot rejoin as a new spectator', async () => {
    setTimers(SLOW);
    try {
      const { room, host } = await makeRoom();
      const watcher = await spectate(ts, room.roomId, '구경꾼');
      host.send('setAiSeats', 4);
      await waitFor(() => room.state.seats.length === 5);
      host.send('start');
      await waitFor(() => watcher.lastView() !== undefined);
      expect(watcher.lastView()).toMatchObject({ viewerId: null, you: null, phase: 'role_reveal' });

      watcher.room.reconnection.maxRetries = 0;
      watcher.room.connection.close(4010);
      await sleep(100);
      expect(room.state.spectators.length).toBe(1); // the seat-less spectator keeps its place for the window
      const again: any = await ts.sdk.reconnect(watcher.room.reconnectionToken);
      const got: { type: string; data: any }[] = [];
      for (const t of ['you', 'view', 'privateChats', 'mafiaChat', 'deadChat', 'replay']) again.onMessage(t, (data: any) => got.push({ type: t, data }));
      await waitFor(() => got.some((g) => g.type === 'view'), 5000, 'view after reconnect');
      expect(got.find((g) => g.type === 'you')!.data).toEqual({ spectator: true });
      expect(got.find((g) => g.type === 'view')!.data).toMatchObject({ viewerId: null, you: null, phase: 'role_reveal' });
      expect(got.map((g) => g.type)).not.toContain('privateChats');
      expect(await joinError(ts, room.roomId, { ...profile('다시'), spectate: true })).toBe('game_started');
    } finally {
      setTimers(FAST);
    }
  });

  it('spectators stay in the room when the host goes back to the lobby', async () => {
    const { room, host } = await makeRoom();
    const watcher = await spectate(ts, room.roomId, '구경꾼');
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    autoPlay(host);
    host.send('start');
    await waitFor(() => room.state.phase === 'ended', 45_000, 'game end');
    await waitFor(() => watcher.lastView()?.phase === 'ended');
    host.send('backToLobby');
    await waitFor(() => room.state.phase === '');
    expect(names(room)).toEqual(['구경꾼']);
    await waitFor(() => watcher.room.state.phase === '');
    expect(watcher.room.state.spectators.length).toBe(1);
  });
});

// 대기실에서 참가자가 관전으로 옮긴다. 방장은 관전할 수 없다 (사용자 2026-10-21)
describe('move to spectators', () => {
  it('a participant gives up the seat and becomes a spectator', async () => {
    const { room, host } = await makeRoom();
    const guest = await join(ts, room.roomId, profile('손님'));
    host.send('setAiSeats', 3);
    await waitFor(() => room.state.seats.length === 5);
    expect(room.state.status).toBe('full');

    guest.send('spectate');
    await waitFor(() => room.state.spectators.length === 1);
    expect(names(room)).toEqual(['손님']);
    expect(room.state.seats.toJSON().map((s: { nickname: string }) => s.nickname)).not.toContain('손님');
    expect(room.state.status).toBe('waiting');
    await waitFor(() => guest.of('you').length > 1);
    expect(guest.of('you').at(-1)).toEqual({ spectator: true });

    // now a spectator: requests are refused, and the freed seat can be taken
    guest.send('setAiSeats', 1);
    await waitFor(() => guest.errors().includes('spectator'));
    await join(ts, room.roomId, profile('새손님'));
    expect(room.state.seats.length).toBe(5);

    // leaving as a spectator just drops off the list
    await guest.room.leave();
    await waitFor(() => room.state.spectators.length === 0);
    expect(room.state.seats.length).toBe(5);
  });

  it('refuses the host (host_cannot_spectate)', async () => {
    const { room, host } = await makeRoom();
    host.send('spectate');
    await waitFor(() => host.errors().includes('host_cannot_spectate'));
    expect(room.state.spectators.length).toBe(0);
    expect(room.state.hostId).toBe(host.seatId());
  });

  it('refuses once the game started and when spectators are full', async () => {
    const { room, host } = await makeRoom();
    const guest = await join(ts, room.roomId, profile('손님'));
    for (let i = 0; i < limits.spectatorMax; i++) await spectate(ts, room.roomId, `구경${i}`);
    guest.send('spectate');
    await waitFor(() => guest.errors().includes('spectators_full'));
    expect(room.state.seats.length).toBe(2);

    host.send('setAiSeats', 3);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => room.state.status === 'playing');
    guest.send('spectate');
    await waitFor(() => guest.errors().includes('game_started'));
  });
});

// 관전자가 빈자리를 눌러 다시 참가자로 (사용자 2026-10-21)
describe('spectator takes a seat', () => {
  it('a spectator takes a free seat with their nickname and photo, and can chat', async () => {
    const { room, host } = await makeRoom();
    const photo = 'data:image/png;base64,AAAA';
    const w = await join(ts, room.roomId, { ...profile('구경꾼', { photo }), spectate: true });
    w.send('takeSeat');
    await waitFor(() => room.state.seats.length === 2);
    expect(room.state.spectators.length).toBe(0);
    const seat = room.state.seats.toJSON().find((s: { nickname: string }) => s.nickname === '구경꾼');
    expect(seat).toMatchObject({ isAI: false, photo });
    await waitFor(() => w.of('you').length > 1);
    expect(w.of('you').at(-1)).toEqual({ seatId: seat.id });
    expect(room.state.hostId).toBe(host.seatId());
    w.send('chat', { text: '참가했어요' });
    await waitFor(() => room.state.chat.length === 1);

    // and back again
    w.send('spectate');
    await waitFor(() => room.state.spectators.length === 1);
    expect(room.state.seats.length).toBe(1);
  });

  it('refuses when the room is full or for a participant', async () => {
    const { room, host } = await makeRoom();
    const w = await spectate(ts, room.roomId, '구경꾼');
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    w.send('takeSeat');
    await waitFor(() => w.errors().includes('room_full'));
    expect(room.state.spectators.length).toBe(1);
    host.send('takeSeat');
    await waitFor(() => host.errors().includes('not_spectator'));
  });
});
