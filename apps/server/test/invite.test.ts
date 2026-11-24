import { createHash } from 'node:crypto';
import type { ColyseusTestServer } from '@colyseus/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { idCode } from '@mafia/engine';
import { createMemoryAccountStore, setAccountStore, type AccountStore } from '../src/auth/AccountStore.js';
import { limits } from '../src/config.js';
import { bootServer, join, profile, sleep, waitFor } from './helpers.js';

// 빈자리 [코드 추가]: 프로필 카드 코드로 사람을 부른다 (사용자 2026-10-28 "코드 추가를 누르면 코드 입력창이 뜨고 코드 입력하고 추가하기 버튼을 누르면
// 해당 코드의 사람을 초대하는데 초대받은 사람이 게임을 플레이 중이라면 초대 이벤트팝업이 안뜨고 플레이 중이 아니라면 우측에 방 이름, 방장 이름, 수락 거절 팝업이 뜨게 해줘")

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
let ts: ColyseusTestServer;
let accounts: AccountStore;
let nAccount = 0;

/** 로그인한 사람 하나: 계정 + 세션 토큰 + 그 계정의 코드 */
function loggedIn() {
  const id = accounts.create({ loginId: `user${++nAccount}`, email: `u${nAccount}@x.io`, passwordHash: 'x', createdAt: 0 })!;
  const token = `tok-${nAccount}`;
  accounts.addSession(sha256(token), id, Date.now() + 60_000);
  return { token, code: accounts.session(sha256(token), Date.now())!.code };
}

/** 사이트 어디서나 붙는 알림 연결. 로그인 토큰만 보낸다(코드는 서버가 계정에서 정한다) */
async function online(user = loggedIn(), extra: Record<string, unknown> = {}) {
  const room: any = await ts.sdk.joinOrCreate('presence', { token: user.token, ...extra });
  const invites: any[] = [];
  room.onMessage('invite', (m: any) => invites.push(m));
  return { room, invites, code: user.code };
}

/** 로그인한 방장이 대기실을 연다. guestHost 면 게스트 방장 */
async function hostRoom(extra: Record<string, unknown> = {}, guestHost = false) {
  const room: any = await ts.createRoom('mafia', { name: '수요일 마피아', visibility: 'public', mode: 'basic', capacity: 6, ...extra });
  const hostUser = loggedIn();
  const host = await join(ts, room.roomId, {
    ...profile('방장'),
    ...(guestHost ? {} : { token: hostUser.token }),
    ...(typeof extra.password === 'string' ? { password: extra.password } : {}),
  });
  return { room, host, hostUser };
}

beforeAll(async () => {
  ts = await bootServer();
});
afterAll(async () => {
  await ts.shutdown();
});
beforeEach(() => {
  accounts = createMemoryAccountStore();
  setAccountStore(accounts);
});

describe('invite by account code (사용자 2026-10-28 "계정에 묶어야지")', () => {
  it('presence needs a login: no token or a bad token is refused', async () => {
    // 게스트는 받지 않는다 (사용자 2026-10-28 "게스트는 ㄴㄴ")
    await expect(ts.sdk.joinOrCreate('presence', { profileId: 'p-x' })).rejects.toThrow();
    await expect(ts.sdk.joinOrCreate('presence', { profileId: 'p-x', token: 'nope' })).rejects.toThrow();
  });

  it('the host invites an online person by the code on their profile card; they get room name, host name and a link', async () => {
    const { room, host } = await hostRoom();
    const guest = await online();
    host.send('invite', { code: `  ${guest.code.toLowerCase()} ` });
    await waitFor(() => guest.invites.length === 1, 3000, 'invite');
    const inv = guest.invites[0];
    expect(inv).toMatchObject({ roomName: '수요일 마피아', hostName: '방장', path: `/r/${room.state.code}` });
    expect(typeof inv.id).toBe('string');
    expect(inv.expiresAt).toBeGreaterThan(Date.now());
    await waitFor(() => host.of('inviteSent').length === 1, 3000, 'sent');
    expect(host.errors()).toEqual([]);
    // 코드·이름을 서로에게 흘리지 않는다
    expect(JSON.stringify(inv)).not.toContain(guest.code);
  });

  it('a guest host can still send invites (only receiving needs a login)', async () => {
    const { host } = await hostRoom({}, true);
    const guest = await online();
    host.send('invite', { code: guest.code });
    await waitFor(() => guest.invites.length === 1, 3000, 'invite');
    expect(host.errors()).toEqual([]);
  });

  it('a private room invite carries the invite token so the link opens it', async () => {
    const { room, host } = await hostRoom({ visibility: 'private', password: '1234' });
    const guest = await online();
    host.send('invite', { code: guest.code });
    await waitFor(() => guest.invites.length === 1, 3000, 'invite');
    expect(guest.invites[0].path).toMatch(new RegExp(`^/r/${room.state.code}\\?invite=[0-9a-f]{32}$`));
  });

  it('unknown/offline, own code, already here, bad format, not host — each refused; nothing delivered', async () => {
    const { room, host, hostUser } = await hostRoom();
    const gUser = loggedIn();
    const g = await join(ts, room.roomId, { ...profile('손님'), token: gUser.token });
    host.send('invite', { code: idCode('p-nobody') });
    host.send('invite', { code: 'BAD' });
    await waitFor(() => host.errors().length === 2, 3000, 'two');
    expect(host.errors()).toEqual(['invite_unavailable', 'invite_bad_code']);
    // 내 코드, 이미 이 방에 있는 사람
    const me = await online(hostUser);
    const there = await online(gUser);
    host.send('invite', { code: me.code });
    host.send('invite', { code: there.code });
    await waitFor(() => host.errors().length === 4, 3000, 'four');
    expect(host.errors().slice(2)).toEqual(['invite_self', 'invite_here']);
    // 방장만
    const other = await online();
    g.send('invite', { code: other.code });
    await waitFor(() => g.errors().length === 1, 3000, 'not host');
    expect(g.errors()).toEqual(['not_host']);
    await sleep(100);
    expect([...me.invites, ...there.invites, ...other.invites]).toEqual([]);
  });

  it('someone in a game (playing or watching one) is not interrupted: no pop-up, and the host gets the same generic refusal', async () => {
    // 손님이 다른 방에서 게임 중
    const busyRoom: any = await ts.createRoom('mafia', { name: '다른 방', visibility: 'public', mode: 'basic', capacity: 5 });
    const busyUser = loggedIn();
    const busy = await join(ts, busyRoom.roomId, { ...profile('바쁨'), token: busyUser.token });
    busy.send('setAiSeats', 4);
    await waitFor(() => busyRoom.state.seats.length === 5);
    busy.send('start');
    await waitFor(() => busyRoom.state.phase === 'role_reveal');
    const busyOnline = await online(busyUser);
    const { host } = await hostRoom();
    host.send('invite', { code: busyOnline.code });
    await waitFor(() => host.errors().length === 1, 3000, 'refused');
    expect(host.errors()).toEqual(['invite_unavailable']);
    await sleep(100);
    expect(busyOnline.invites).toEqual([]);
  });

  it('after the game starts the host cannot invite any more', async () => {
    const { room, host } = await hostRoom({ capacity: 5 });
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    const g = await online();
    host.send('invite', { code: g.code });
    await waitFor(() => host.errors().length === 1, 3000, 'refused');
    expect(host.errors()).toEqual(['game_started']);
    expect(g.invites).toEqual([]);
  });

  it(`a host can send at most ${limits.invitesPerMinute} invites a minute`, async () => {
    const { host } = await hostRoom();
    const g = await online();
    for (let i = 0; i < limits.invitesPerMinute + 2; i++) host.send('invite', { code: g.code });
    await waitFor(() => g.invites.length === limits.invitesPerMinute && host.errors().length === 2, 3000, 'limited');
    expect(host.errors()).toEqual(['rate_limited', 'rate_limited']);
  });

  it('every tab of the invitee gets it; a closed tab stops getting them', async () => {
    // 같은 계정이면 탭·기기마다 받는다
    const user = loggedIn();
    const a = await online(user);
    const b = await online(user);
    const { host } = await hostRoom();
    host.send('invite', { code: user.code });
    await waitFor(() => a.invites.length === 1 && b.invites.length === 1, 3000, 'both');
    await b.room.leave();
    await sleep(100);
    host.send('invite', { code: user.code });
    await waitFor(() => a.invites.length === 2, 3000, 'a again');
    expect(b.invites).toHaveLength(1);
  });

  // 사용자 2026-10-28 "계정에 묶어야지": 코드는 계정에서 나온다. 남의 브라우저 프로필 ID 를 대도 그 사람 초대를 가로챌 수 없다
  it("a logged-in user cannot receive another account's invites by sending that user's profileId", async () => {
    const victim = await online(loggedIn(), { profileId: 'p-victim' });
    const attacker = await online(loggedIn(), { profileId: 'p-victim' }); // 자기 로그인 + 피해자의 프로필 ID
    const { host } = await hostRoom();
    host.send('invite', { code: victim.code });
    await waitFor(() => victim.invites.length === 1, 3000, 'victim');
    // 예전 카드 코드(프로필 ID 에서 만든 값)로는 아무도 받지 않는다
    host.send('invite', { code: idCode('p-victim') });
    await waitFor(() => host.errors().length === 1, 3000, 'refused');
    expect(host.errors()).toEqual(['invite_unavailable']);
    await sleep(100);
    expect(attacker.invites).toEqual([]);
    expect(victim.invites).toHaveLength(1);
  });
});
