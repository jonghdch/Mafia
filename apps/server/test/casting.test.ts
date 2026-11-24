import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ColyseusTestServer } from '@colyseus/testing/TestServer';
import type { CastingView, MysteryView } from '@mafia/engine';
import { getScenario } from '../src/mystery/scenarios.js';
import { bootServer, FAST, join, profile, setTimers, sleep, waitFor, type TestClient } from './helpers.js';

// 머더 미스터리 배역 고르기 (design.md "배정" 2026-11-24 "배역은 스스로 정하도록")
// test-mansion: 꼭 필요한 배역 4개(정원사·집사·조카·요리사) + 빠질 수 있는 주치의·화가, 인원 4~6

let ts: ColyseusTestServer;
beforeAll(async () => {
  setTimers(FAST);
  ts = await bootServer();
});
afterEach(async () => {
  setTimers(FAST);
  await ts.cleanup();
});
afterAll(async () => {
  await ts.shutdown();
});

const base = { name: '저택', visibility: 'public', kind: 'mystery', scenarioId: 'test-mansion', capacity: 4 };
const lastCast = (c: TestClient) => (c.of('mcast') as CastingView[]).at(-1);
const lastView = (c: TestClient) => (c.of('mview') as MysteryView[]).at(-1);
const myRole = (c: TestClient) => lastCast(c)?.players.find((p) => p.id === c.seatId())?.roleId;

/** 사람 n - aiSeats 명 + AI aiSeats 명 */
async function makeFull(n: number, aiSeats = 0) {
  const opts = { ...base, capacity: n };
  const room: any = await ts.createRoom('mafia', opts);
  const host = await join(ts, room.roomId, { ...opts, ...profile('방장') });
  const guests: TestClient[] = [];
  for (let i = 1; i < n - aiSeats; i++) guests.push(await join(ts, room.roomId, { ...opts, ...profile(`손님${i}`) }));
  if (aiSeats) host.send('setAiSeats', aiSeats);
  await waitFor(() => room.state.seats.length === n);
  return { room, host, guests, all: [host, ...guests] };
}

describe('mystery casting', () => {
  it('everyone picks a role (first come, changeable); once all have picked, reading starts with those roles', async () => {
    setTimers({ ...FAST, castingMs: 60_000 });
    const { room, host, guests, all } = await makeFull(4);
    host.send('start');
    await waitFor(() => all.every((c) => lastCast(c)), 5000, 'casting views');
    expect(room.state.phase).toBe('casting');
    const first = lastCast(host)!;
    expect(first.roles.map((r) => r.name)).toEqual(['정원사', '집사', '조카', '요리사', '주치의', '화가']);
    // 고르는 동안 범인도, 남의 비밀도 없다. 엔진 판은 아직 만들지 않았다
    const story = getScenario('test-mansion')!;
    const text = JSON.stringify(first);
    for (const r of story.roles) expect(text).not.toContain(r.secret);
    for (const c of story.culprits) expect(text).not.toContain(c.motive);
    expect((room as any).session.inCasting).toBe(true);
    // 4명 = 꼭 필요한 배역 수 → 빠질 수 있는 배역은 닫혀 있다
    expect(first.roles.filter((r) => !r.open).map((r) => r.id)).toEqual(['doctor', 'painter']);

    host.send('pickRole', { roleId: 'gardener' });
    await waitFor(() => lastCast(guests[0]!)?.roles.find((r) => r.id === 'gardener')?.takenBy === host.seatId(), 5000, 'taken');
    guests[0]!.send('pickRole', { roleId: 'gardener' });
    await waitFor(() => guests[0]!.errors().includes('role_taken'), 5000, 'role_taken');
    // 바꾸기: 방장이 집사로 옮기면 정원사가 풀린다
    host.send('pickRole', { roleId: 'butler' });
    await waitFor(() => lastCast(guests[0]!)?.roles.find((r) => r.id === 'gardener')?.takenBy === null, 5000, 'freed');
    guests[0]!.send('pickRole', { roleId: 'gardener' });
    guests[1]!.send('pickRole', { roleId: 'niece' });
    await waitFor(() => lastCast(host)?.players.filter((p) => p.roleId).length === 3, 5000, 'three picks');
    expect(lastView(host)).toBeUndefined();
    guests[2]!.send('pickRole', { roleId: 'cook' });
    await waitFor(() => all.every((c) => lastView(c)?.phase === 'reading'), 5000, 'reading');
    expect(room.state.phase).toBe('reading');
    expect(lastView(host)!.you!.roleId).toBe('butler');
    expect(lastView(guests[0]!)!.you!.roleId).toBe('gardener');
    expect(lastView(guests[2]!)!.you!.roleId).toBe('cook');
    expect(['gardener', 'butler', 'niece']).toContain((room as any).session.snapshot.setup.culprit);
    for (const c of all) expect(c.errors().filter((e) => e !== 'role_taken')).toEqual([]);
  }, 20_000);

  it('[다시 고르기] gives the role back; game messages and closed roles are refused while casting', async () => {
    setTimers({ ...FAST, castingMs: 60_000 });
    const { host, guests } = await makeFull(4);
    host.send('start');
    await waitFor(() => lastCast(host), 5000, 'casting');
    host.send('pickRole', { roleId: 'niece' });
    await waitFor(() => myRole(host) === 'niece', 5000, 'picked');
    host.send('pickRole', { roleId: null });
    await waitFor(() => myRole(host) === null, 5000, 'unpicked');
    guests[0]!.send('ready');
    await waitFor(() => guests[0]!.errors().length === 1, 5000, 'ready refused');
    guests[0]!.send('pickRole', { roleId: 'nope' });
    await waitFor(() => guests[0]!.errors().length === 2, 5000, 'unknown role');
    guests[0]!.send('pickRole', { roleId: 'doctor' });
    await waitFor(() => guests[0]!.errors().length === 3, 5000, 'closed role');
    expect(guests[0]!.errors()).toEqual(['wrong_phase', 'invalid_target', 'role_closed']);
  }, 20_000);

  it('when time runs out the rest get the remaining roles at random; picks are kept', async () => {
    setTimers({ ...FAST, castingMs: 400 });
    const { host, guests, all } = await makeFull(5);
    host.send('start');
    await waitFor(() => lastCast(host), 5000, 'casting');
    host.send('pickRole', { roleId: 'painter' });
    await waitFor(() => all.every((c) => lastView(c)?.phase === 'reading'), 5000, 'reading');
    expect(lastView(host)!.you!.roleId).toBe('painter');
    // 5명: 꼭 필요한 배역 4개 + 방장이 고른 화가. 주치의는 빠진다
    expect(lastView(host)!.players.map((p) => p.role.id).sort()).toEqual(['butler', 'cook', 'gardener', 'niece', 'painter']);
    // 끝난 뒤의 pickRole 은 받지 않는다
    guests[0]!.send('pickRole', { roleId: 'doctor' });
    await waitFor(() => guests[0]!.errors().includes('wrong_phase'), 5000, 'wrong_phase');
  }, 20_000);

  it('test bots pick only after every person has picked, from the roles left', async () => {
    setTimers({ ...FAST, castingMs: 60_000 });
    const { host } = await makeFull(4, 3);
    host.send('start');
    await waitFor(() => lastCast(host), 5000, 'casting');
    await sleep(100);
    // 사람이 아직 안 골랐으니 봇도 기다린다
    expect(lastCast(host)!.players.every((p) => p.roleId === null)).toBe(true);
    host.send('pickRole', { roleId: 'cook' });
    await waitFor(() => lastView(host)?.phase === 'reading', 5000, 'reading');
    expect(lastView(host)!.you!.roleId).toBe('cook');
    expect(lastView(host)!.players.map((p) => p.role.id).sort()).toEqual(['butler', 'cook', 'gardener', 'niece']);
    expect(host.errors()).toEqual([]);
  }, 20_000);

  it('a spectator sees the public casting view and cannot pick', async () => {
    setTimers({ ...FAST, castingMs: 60_000 });
    const { room, host } = await makeFull(4);
    const watcher = await join(ts, room.roomId, { ...base, ...profile('구경꾼'), spectate: true });
    await waitFor(() => room.state.spectators.length === 1, 5000, 'spectator');
    host.send('start');
    await waitFor(() => lastCast(watcher), 5000, 'spectator view');
    expect(lastCast(watcher)!.viewerId).toBeNull();
    expect(lastCast(watcher)!.roles.every((r) => !r.open)).toBe(true);
  }, 20_000);
});
