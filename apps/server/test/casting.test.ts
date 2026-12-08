import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ColyseusTestServer } from '@colyseus/testing/TestServer';
import type { CastingView, MysteryView } from '@mafia/engine';
import { getScenario } from '../src/mystery/scenarios.js';
import { bootServer, FAST, join, profile, setTimers, sleep, waitFor, type TestClient } from './helpers.js';

// 머더 미스터리 배역 고르기 (design.md "배정" 2026-11-24 "배역은 스스로 정하도록")
// test-mansion: 배역 5개(정원사·집사·손자·요리사·주치의) 모두 필요, 인원은 늘 5명. 범인은 집사 고정 (사용자 2026-12-08)
// (사용자 2026-11-26 "무조건 5명이서 할 수 있게")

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

const base = { name: '저택', visibility: 'public', kind: 'mystery', scenarioId: 'test-mansion', capacity: 5 };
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
    const { room, host, guests, all } = await makeFull(5);
    host.send('start');
    await waitFor(() => all.every((c) => lastCast(c)), 5000, 'casting views');
    expect(room.state.phase).toBe('casting');
    const first = lastCast(host)!;
    expect(first.roles.map((r) => r.name)).toEqual(['정원사', '집사', '손자', '요리사', '주치의']);
    // 고르는 동안 범인도, 남의 비밀도 없다. 엔진 판은 아직 만들지 않았다
    const story = getScenario('test-mansion')!;
    const text = JSON.stringify(first);
    for (const r of story.roles) expect(text).not.toContain(r.secret);
    for (const c of story.culprits) expect(text).not.toContain(c.motive);
    expect((room as any).session.inCasting).toBe(true);
    // 5명 = 배역 5개 → 모두 열려 있다
    expect(first.roles.every((r) => r.open)).toBe(true);

    host.send('pickRole', { roleId: 'gardener' });
    await waitFor(() => lastCast(guests[0]!)?.roles.find((r) => r.id === 'gardener')?.takenBy === host.seatId(), 5000, 'taken');
    guests[0]!.send('pickRole', { roleId: 'gardener' });
    await waitFor(() => guests[0]!.errors().includes('role_taken'), 5000, 'role_taken');
    // 바꾸기: 방장이 집사로 옮기면 정원사가 풀린다
    host.send('pickRole', { roleId: 'butler' });
    await waitFor(() => lastCast(guests[0]!)?.roles.find((r) => r.id === 'gardener')?.takenBy === null, 5000, 'freed');
    guests[0]!.send('pickRole', { roleId: 'gardener' });
    guests[1]!.send('pickRole', { roleId: 'grandson' });
    await waitFor(() => lastCast(host)?.players.filter((p) => p.roleId).length === 3, 5000, 'three picks');
    expect(lastView(host)).toBeUndefined();
    guests[2]!.send('pickRole', { roleId: 'cook' });
    await waitFor(() => lastCast(host)?.players.filter((p) => p.roleId).length === 4, 5000, 'four picks');
    expect(lastView(host)).toBeUndefined();
    guests[3]!.send('pickRole', { roleId: 'doctor' });
    await waitFor(() => all.every((c) => lastView(c)?.phase === 'reading'), 5000, 'reading');
    expect(room.state.phase).toBe('reading');
    expect(lastView(host)!.you!.roleId).toBe('butler');
    expect(lastView(guests[0]!)!.you!.roleId).toBe('gardener');
    expect(lastView(guests[2]!)!.you!.roleId).toBe('cook');
    expect((room as any).session.snapshot.setup.culprit).toBe('butler');
    for (const c of all) expect(c.errors().filter((e) => e !== 'role_taken')).toEqual([]);
  }, 20_000);

  it('[다시 고르기] gives the role back; game messages and taken roles are refused while casting', async () => {
    setTimers({ ...FAST, castingMs: 60_000 });
    const { host, guests } = await makeFull(5);
    host.send('start');
    await waitFor(() => lastCast(host), 5000, 'casting');
    host.send('pickRole', { roleId: 'grandson' });
    await waitFor(() => myRole(host) === 'grandson', 5000, 'picked');
    host.send('pickRole', { roleId: null });
    await waitFor(() => myRole(host) === null, 5000, 'unpicked');
    guests[0]!.send('ready');
    await waitFor(() => guests[0]!.errors().length === 1, 5000, 'ready refused');
    guests[0]!.send('pickRole', { roleId: 'nope' });
    await waitFor(() => guests[0]!.errors().length === 2, 5000, 'unknown role');
    guests[1]!.send('pickRole', { roleId: 'doctor' });
    await waitFor(() => myRole(guests[1]!) === 'doctor', 5000, 'doctor picked');
    guests[0]!.send('pickRole', { roleId: 'doctor' });
    await waitFor(() => guests[0]!.errors().length === 3, 5000, 'taken role');
    expect(guests[0]!.errors()).toEqual(['wrong_phase', 'invalid_target', 'role_taken']);
  }, 20_000);

  it('when time runs out the rest get the remaining roles at random; picks are kept', async () => {
    setTimers({ ...FAST, castingMs: 400 });
    const { host, guests, all } = await makeFull(5);
    host.send('start');
    await waitFor(() => lastCast(host), 5000, 'casting');
    host.send('pickRole', { roleId: 'doctor' });
    await waitFor(() => all.every((c) => lastView(c)?.phase === 'reading'), 5000, 'reading');
    expect(lastView(host)!.you!.roleId).toBe('doctor');
    // 5명: 배역 5개가 모두 나간다
    expect(lastView(host)!.players.map((p) => p.role.id).sort()).toEqual(['butler', 'cook', 'doctor', 'gardener', 'grandson']);
    // 끝난 뒤의 pickRole 은 받지 않는다
    guests[0]!.send('pickRole', { roleId: 'gardener' });
    await waitFor(() => guests[0]!.errors().includes('wrong_phase'), 5000, 'wrong_phase');
  }, 20_000);

  it('test bots pick only after every person has picked, from the roles left', async () => {
    setTimers({ ...FAST, castingMs: 60_000 });
    const { host } = await makeFull(5, 4);
    host.send('start');
    await waitFor(() => lastCast(host), 5000, 'casting');
    await sleep(100);
    // 사람이 아직 안 골랐으니 봇도 기다린다
    expect(lastCast(host)!.players.every((p) => p.roleId === null)).toBe(true);
    host.send('pickRole', { roleId: 'cook' });
    await waitFor(() => lastView(host)?.phase === 'reading', 5000, 'reading');
    expect(lastView(host)!.you!.roleId).toBe('cook');
    expect(lastView(host)!.players.map((p) => p.role.id).sort()).toEqual(['butler', 'cook', 'doctor', 'gardener', 'grandson']);
    expect(host.errors()).toEqual([]);
  }, 20_000);

  it('a spectator sees the public casting view and cannot pick', async () => {
    setTimers({ ...FAST, castingMs: 60_000 });
    const { room, host } = await makeFull(5);
    const watcher = await join(ts, room.roomId, { ...base, ...profile('구경꾼'), spectate: true });
    await waitFor(() => room.state.spectators.length === 1, 5000, 'spectator');
    host.send('start');
    await waitFor(() => lastCast(watcher), 5000, 'spectator view');
    expect(lastCast(watcher)!.viewerId).toBeNull();
    expect(lastCast(watcher)!.roles.every((r) => !r.open)).toBe(true);
  }, 20_000);

  // 회귀: 인원은 이야기의 players(5~5)로 고정 (사용자 2026-11-26 "무조건 5명이서 할 수 있게")
  it('the mansion is always five: a 4-seat room is refused, and four people in a 5-seat room cannot start', async () => {
    const story = getScenario('test-mansion')!;
    expect(story.players).toEqual({ min: 5, max: 5 });
    expect(story.roles.some((r) => r.optional)).toBe(false);
    for (const capacity of [4, 6]) await expect(ts.createRoom('mafia', { ...base, capacity })).rejects.toThrow();
    const room: any = await ts.createRoom('mafia', base);
    const host = await join(ts, room.roomId, { ...base, ...profile('방장') });
    for (let i = 1; i < 4; i++) await join(ts, room.roomId, { ...base, ...profile(`손님${i}`) });
    await waitFor(() => room.state.seats.length === 4);
    host.send('start');
    await waitFor(() => host.errors().includes('not_enough_players'), 5000, 'refused');
    expect(room.session).toBeUndefined();
    expect(lastCast(host)).toBeUndefined();
  }, 20_000);
});
