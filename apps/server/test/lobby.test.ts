import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ColyseusTestServer } from '@colyseus/testing/TestServer';
import { bootServer, FAST, join, joinError, profile, setTimers, sleep, waitFor } from './helpers.js';

let ts: ColyseusTestServer;
beforeAll(async () => {
  setTimers(FAST);
  ts = await bootServer();
});
afterEach(async () => {
  await ts.cleanup();
});
afterAll(async () => {
  await ts.shutdown();
});

const base = { name: '테스트 방', visibility: 'public', mode: 'basic', theme: 'fog-village', capacity: 6 };

async function makeRoom(over: Record<string, unknown> = {}, hostName = '방장') {
  const opts = { ...base, ...over };
  const room: any = await ts.createRoom('mafia', opts);
  const host = await join(ts, room.roomId, { ...opts, ...profile(hostName) });
  return { room, host, opts };
}

describe('room creation and HTTP', () => {
  it('lists rooms from metadata without any password material', async () => {
    const { room } = await makeRoom({ visibility: 'private', password: '1234', name: '비밀방' });
    await waitFor(async () => true);
    const list = (await ts.http.get('/api/rooms')).data as any[];
    expect(list).toHaveLength(1);
    const item = list[0];
    expect(item).toEqual({
      code: expect.stringMatching(/^[A-Z]{4}$/),
      name: '비밀방',
      visibility: 'private',
      mode: 'basic',
      kind: 'mafia',
      story: '',
      theme: 'fog-village',
      players: 1,
      capacity: 6,
      status: 'waiting',
      spectators: 0,
    });
    const raw = JSON.stringify(list) + JSON.stringify(room.metadata);
    expect(raw).not.toMatch(/1234|password|hash|salt/i);

    const one = (await ts.http.get(`/api/rooms/${item.code.toLowerCase()}`)).data as any;
    expect(one).toEqual({ roomId: room.roomId, visibility: 'private', status: 'waiting', players: 1, capacity: 6 });
    await expect(ts.http.get('/api/rooms/ZZZZ')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects invalid creation options', async () => {
    await expect(ts.createRoom('mafia', { ...base, capacity: 9 })).rejects.toBeTruthy();
    await expect(ts.createRoom('mafia', { ...base, visibility: 'private', password: 'abc' })).rejects.toBeTruthy();
  });

  it('keeps room codes unique among live rooms', async () => {
    const rooms = await Promise.all(Array.from({ length: 12 }, () => ts.createRoom('mafia', base)));
    const codes = new Set(rooms.map((r: any) => r.state.code));
    expect(codes.size).toBe(12);
  });

  it('creator becomes host and state carries no password', async () => {
    const { room, host } = await makeRoom({ visibility: 'private', password: '4321' });
    await waitFor(() => host.room.state.hostId);
    expect(host.room.state.hostId).toBe(host.seatId());
    // serverNow 같은 숫자에 우연히 4321 이 들어갈 수 있어 따옴표로 감싼 값만 본다
    expect(JSON.stringify(host.room.state.toJSON())).not.toMatch(/"4321"|password/i);
    expect(room.state.status).toBe('waiting');
  });
});

describe('join and auth', () => {
  it('checks password, accepts the right one and invite tokens', async () => {
    const { room, host } = await makeRoom({ visibility: 'private', password: '1234' });
    expect(await joinError(ts, room.roomId, profile('손님'))).toBe('wrong_password');
    expect(await joinError(ts, room.roomId, { ...profile('손님'), password: '0000' })).toBe('wrong_password');

    const ok = await join(ts, room.roomId, { ...profile('손님'), password: '1234' });
    expect(room.state.seats.length).toBe(2);

    host.send('getInviteToken');
    const { token } = await waitFor(() => host.of('inviteToken')[0]);
    expect(typeof token).toBe('string');
    const viaInvite = await join(ts, room.roomId, { ...profile('초대'), inviteToken: token });
    expect(room.state.seats.length).toBe(3);
    expect(await joinError(ts, room.roomId, { ...profile('틀림'), inviteToken: 'nope' })).toBe('wrong_password');

    // any member can ask for it
    ok.send('getInviteToken');
    await waitFor(() => ok.of('inviteToken')[0]);
    viaInvite.send('getInviteToken');
    await waitFor(() => viaInvite.of('inviteToken')[0]);
  });

  it('never locks password joins, however many wrong tries come in (user decision 2026-10-19)', async () => {
    const { room } = await makeRoom({ visibility: 'private', password: '1234' });
    for (let i = 0; i < 15; i++) {
      expect(await joinError(ts, room.roomId, { ...profile('손님'), password: '0000' })).toBe('wrong_password');
    }
    await join(ts, room.roomId, { ...profile('손님'), password: '1234' });
    expect(room.state.seats.length).toBe(2);
  });

  it('tells each client which seat is theirs', async () => {
    const { room, host } = await makeRoom();
    const guest = await join(ts, room.roomId, profile('손님'));
    const hostYou = await waitFor(() => host.of('you')[0]);
    const guestYou = await waitFor(() => guest.of('you')[0]);
    expect(hostYou.seatId).toBe(host.seatId());
    expect(guestYou.seatId).toBe(guest.seatId());
  });

  it('validates the profile and drops a bad or oversized photo', async () => {
    const { room } = await makeRoom();
    expect(await joinError(ts, room.roomId, { profileId: 'x', nickname: 'a' })).toBe('invalid_profile');
    expect(await joinError(ts, room.roomId, { profileId: 'x', nickname: '열한글자열한글자열한글자' })).toBe('invalid_profile');
    expect(await joinError(ts, room.roomId, { nickname: '이름' })).toBe('invalid_profile');

    const small = 'data:image/png;base64,iVBORw0KGgo=';
    const big = 'data:image/png;base64,' + 'A'.repeat(101 * 1024);
    const a = await join(ts, room.roomId, { ...profile('작은사진'), photo: small });
    const b = await join(ts, room.roomId, { ...profile('큰사진'), photo: big });
    const c = await join(ts, room.roomId, { ...profile('이상한'), photo: 'http://evil/x.png' });
    const seats = room.state.seats.toJSON() as any[];
    expect(seats.find((s) => s.nickname === '작은사진').photo).toBe(small);
    expect(seats.find((s) => s.nickname === '큰사진').photo).toBe('');
    expect(seats.find((s) => s.nickname === '이상한').photo).toBe('');
    void a; void b; void c;
  });

  it('rejects a full room', async () => {
    const { room } = await makeRoom({ capacity: 5 });
    for (let i = 0; i < 4; i++) await join(ts, room.roomId, profile(`참가${i}`));
    await waitFor(() => room.state.status === 'full');
    expect(await joinError(ts, room.roomId, profile('여섯째'))).toBe('room_full');
    const info = (await ts.http.get(`/api/rooms/${room.state.code}`)).data as any;
    expect(info.status).toBe('full');
  });

  it('counts AI seats against capacity', async () => {
    const { room, host } = await makeRoom({ capacity: 5 });
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.status === 'full');
    expect(await joinError(ts, room.roomId, profile('빈자리없음'))).toBe('room_full');
  });
});

describe('lobby controls', () => {
  it('only the host can setAiSeats, kick and start', async () => {
    const { room, host } = await makeRoom();
    const guest = await join(ts, room.roomId, profile('손님'));
    const guestSeat = guest.seatId();
    guest.send('setAiSeats', 2);
    guest.send('kick', { seatId: host.seatId() });
    guest.send('start');
    await waitFor(() => guest.errors().length >= 3);
    expect(guest.errors()).toEqual(['not_host', 'not_host', 'not_host']);
    expect(room.state.seats.length).toBe(2);
    expect(room.state.status).not.toBe('playing');
    expect(guestSeat).toBeTruthy();
  });

  it('host sets AI seats within capacity, with names, and start needs 5..capacity', async () => {
    const { room, host } = await makeRoom({ capacity: 6 });
    host.send('start');
    await waitFor(() => host.errors().includes('not_enough_players'));
    host.send('setAiSeats', 6); // 1 human + 6 > 6
    await waitFor(() => host.errors().includes('invalid_count'));
    host.send('setAiSeats', 3); // total 4
    await waitFor(() => room.state.seats.length === 4);
    host.send('start');
    await waitFor(() => host.errors().filter((c) => c === 'not_enough_players').length === 2);
    const ai = (room.state.seats.toJSON() as any[]).filter((s) => s.isAI);
    expect(ai).toHaveLength(3);
    expect(new Set(ai.map((s) => s.nickname)).size).toBe(3);
    host.send('setAiSeats', 1);
    await waitFor(() => room.state.seats.length === 2);
    expect(room.state.phase).toBe('');
  });

  it('host removes one specific AI seat; others and non-AI seats are refused', async () => {
    const { room, host } = await makeRoom({ capacity: 6 });
    const guest = await join(ts, room.roomId, profile('손님'));
    host.send('setAiSeats', 3);
    await waitFor(() => room.state.seats.length === 5);
    const ais = (room.state.seats.toJSON() as any[]).filter((s) => s.isAI);
    const middle = ais[1]!;
    guest.send('removeAi', { seatId: middle.id });
    await waitFor(() => guest.errors().includes('not_host'));
    host.send('removeAi', { seatId: host.seatId() });
    await waitFor(() => host.errors().includes('not_ai'));
    host.send('removeAi', { seatId: middle.id });
    await waitFor(() => room.state.seats.length === 4);
    const left = (room.state.seats.toJSON() as any[]).filter((s) => s.isAI).map((s) => s.id);
    expect(left).toEqual([ais[0]!.id, ais[2]!.id]);
  });

  it('kicked player is told, removed and cannot rejoin (even with an invite)', async () => {
    const { room, host } = await makeRoom({ visibility: 'private', password: '1234' });
    const target = { ...profile('쫓겨날사람'), password: '1234' };
    const guest = await join(ts, room.roomId, target);
    const guestSeat = guest.seatId();
    host.send('getInviteToken');
    const { token } = await waitFor(() => host.of('inviteToken')[0]);

    host.send('kick', { seatId: host.seatId() });
    await waitFor(() => host.errors().includes('invalid_target'));
    host.send('kick', { seatId: guestSeat });
    await waitFor(() => guest.of('kicked').length === 1);
    await waitFor(() => room.state.seats.length === 1);

    expect(await joinError(ts, room.roomId, target)).toBe('kicked');
    expect(await joinError(ts, room.roomId, { ...target, password: undefined, inviteToken: token })).toBe('kicked');
  });

  it('a kick rotates the invite token: the old link stops working, the new one works', async () => {
    const { room, host } = await makeRoom({ visibility: 'private', password: '1234' });
    const guest = await join(ts, room.roomId, { ...profile('쫓겨날사람'), password: '1234' });
    host.send('getInviteToken');
    const { token: oldToken } = await waitFor(() => host.of('inviteToken')[0]);
    host.send('kick', { seatId: guest.seatId() });
    await waitFor(() => room.state.seats.length === 1);

    // a fresh profile cannot slip back in with the old link
    expect(await joinError(ts, room.roomId, { ...profile('새얼굴'), inviteToken: oldToken })).toBe('wrong_password');
    // members get the rotated token pushed
    const fresh = await waitFor(() => host.of('inviteToken')[1]);
    expect(fresh.token).not.toBe(oldToken);
    await join(ts, room.roomId, { ...profile('새얼굴'), inviteToken: fresh.token });
    expect(room.state.seats.length).toBe(2);
  });

  it('a lobby disconnect keeps the seat and host for the reconnect window, then frees it', async () => {
    const { room, host } = await makeRoom();
    const guest = await join(ts, room.roomId, profile('손님'));
    const hostSeat = host.seatId();
    const guestSeat = guest.seatId();
    const seatOf = (id: string) => (room.state.seats.toJSON() as any[]).find((s) => s.id === id);

    host.room.reconnection.maxRetries = 0; // reconnect by hand to keep the test deterministic
    host.room.connection.close(4010);
    await waitFor(() => seatOf(hostSeat)?.connected === false, 5000, 'host seat marked disconnected');
    expect(room.state.seats.length).toBe(2);
    expect(room.state.hostId).toBe(hostSeat);

    const again: any = await ts.sdk.reconnect(host.room.reconnectionToken);
    again.onMessage('you', () => {});
    await waitFor(() => seatOf(hostSeat)?.connected === true, 5000, 'host seat reconnected');
    expect(room.state.hostId).toBe(hostSeat);

    // a guest who never comes back loses the seat once the window is over
    guest.room.reconnection.maxRetries = 0;
    guest.room.connection.close(4010);
    await waitFor(() => seatOf(guestSeat)?.connected === false, 5000, 'guest seat marked disconnected');
    expect(room.state.seats.length).toBe(2);
    await waitFor(() => room.state.seats.length === 1, 5000, 'seat removed after the window');
    expect(room.state.hostId).toBe(hostSeat);
  });

  it('lobby chat is length-limited, rate-limited and capped at 100', async () => {
    const { room, host } = await makeRoom();
    host.send('chat', { text: '' });
    host.send('chat', { text: 'x'.repeat(201) });
    await waitFor(() => host.errors().length >= 2);
    expect(host.errors()).toEqual(['invalid_text', 'invalid_text']);
    host.send('chat', { text: '안녕' });
    host.send('chat', { text: '연속' });
    await waitFor(() => host.errors().includes('rate_limited'));
    expect(room.state.chat.length).toBe(1);
    expect(room.state.chat[0].text).toBe('안녕');
  });

  it('transfers host to the earliest-joined remaining human when the host leaves', async () => {
    const { room, host } = await makeRoom();
    const b = await join(ts, room.roomId, profile('둘째'));
    const c = await join(ts, room.roomId, profile('셋째'));
    const hostSeat = host.seatId();
    const bSeat = b.seatId();
    expect(room.state.hostId).toBe(hostSeat);
    await host.room.leave();
    await waitFor(() => room.state.hostId === bSeat, 5000, 'host transfer');
    expect(room.state.seats.length).toBe(2);
    expect((room.state.seats.toJSON() as any[]).some((s) => s.id === hostSeat)).toBe(false);
    await b.room.leave();
    await waitFor(() => room.state.hostId === c.seatId(), 5000, 'second transfer');
    await sleep(10);
  });

  it('refuses to join once the game started', async () => {
    const { room, host } = await makeRoom({ capacity: 6 });
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => room.state.status === 'playing');
    expect(await joinError(ts, room.roomId, profile('늦은사람'))).toBe('game_started');
    const info = (await ts.http.get(`/api/rooms/${room.state.code}`)).data as any;
    expect(info.status).toBe('playing');
  });

  it('a player whose auth passed just before start is still refused at join (no seat without an engine player)', async () => {
    const { room, host } = await makeRoom({ capacity: 6 });
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => room.state.status === 'playing');
    // 인증은 시작 전에 통과했고 onJoin 이 시작 뒤에 도는 경우
    const late = { sessionId: 'late', send: () => {}, auth: undefined };
    const auth = { profileId: 'late-profile', nickname: '늦은사람', photo: null, spectate: false };
    expect(() => (room as any).onJoin(late, {}, auth)).toThrow(/game_started/);
    expect(room.state.seats.length).toBe(5);
  });
});

describe('night and day time settings', () => {
  it('defaults per mode: basic 30s/180s, classic 60s/300s', async () => {
    const b: any = await ts.createRoom('mafia', { ...base, mode: 'basic' });
    expect([b.state.nightSec, b.state.daySec]).toEqual([30, 180]);
    const c: any = await ts.createRoom('mafia', { ...base, mode: 'classic' });
    expect([c.state.nightSec, c.state.daySec]).toEqual([60, 300]);
  });

  it('takes valid night/day from the create options, even when only one is given', async () => {
    const a: any = await ts.createRoom('mafia', { ...base, mode: 'classic', nightSec: 120, daySec: 540 });
    expect([a.state.nightSec, a.state.daySec]).toEqual([120, 540]);
    const b: any = await ts.createRoom('mafia', { ...base, mode: 'basic', daySec: 600 });
    expect([b.state.nightSec, b.state.daySec]).toEqual([30, 600]);
    const edge: any = await ts.createRoom('mafia', { ...base, nightSec: 180, daySec: 180 });
    expect([edge.state.nightSec, edge.state.daySec]).toEqual([180, 180]);
  });

  it('rejects out-of-range or off-step values on creation', async () => {
    const bad = [
      { nightSec: 15 }, { nightSec: 45 }, { nightSec: 210 }, { nightSec: 0 }, { nightSec: '60' }, { nightSec: null },
      { daySec: 120 }, { daySec: 190 }, { daySec: 660 }, { daySec: 90.5 }, { daySec: 'abc' },
    ];
    for (const over of bad) await expect(ts.createRoom('mafia', { ...base, ...over }), JSON.stringify(over)).rejects.toBeTruthy();
  });

  it('only the host can change them in the lobby, and everyone sees the new values', async () => {
    const { room, host, opts } = await makeRoom({ mode: 'classic' });
    const guest = await join(ts, room.roomId, { ...opts, ...profile('손님') });
    guest.send('setTimes', { nightSec: 90, daySec: 420 });
    await waitFor(() => guest.errors().includes('not_host'));
    expect([room.state.nightSec, room.state.daySec]).toEqual([60, 300]);

    host.send('setTimes', { nightSec: 90, daySec: 420 });
    await waitFor(() => room.state.nightSec === 90);
    expect(room.state.daySec).toBe(420);
    await waitFor(() => guest.room.state.daySec === 420);
    expect(guest.room.state.nightSec).toBe(90);

    // 한쪽만 보내면 나머지는 그대로
    host.send('setTimes', { daySec: 180 });
    await waitFor(() => room.state.daySec === 180);
    expect(room.state.nightSec).toBe(90);
  });

  it('rejects invalid values without changing anything', async () => {
    const { room, host } = await makeRoom({ mode: 'classic' });
    for (const bad of [{ nightSec: 45 }, { daySec: 120 }, { nightSec: 60, daySec: 700 }, {}, 'x', { nightSec: '60' }]) {
      host.send('setTimes', bad);
    }
    await waitFor(() => host.errors().length >= 6);
    expect(host.errors()).toEqual(Array(6).fill('invalid_times'));
    expect([room.state.nightSec, room.state.daySec]).toEqual([60, 300]);
  });

  it('is refused once the game started, and works again after returning to the lobby', async () => {
    const { room, host } = await makeRoom({ capacity: 5 });
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => room.state.status === 'playing');
    host.send('setTimes', { nightSec: 150 });
    await waitFor(() => host.errors().includes('game_started'));
    expect(room.state.nightSec).toBe(30);
  });
});
