import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ColyseusTestServer } from '@colyseus/testing/TestServer';
import type { MysteryView } from '@mafia/engine';
import { parseSignal, talkModeChange, VoiceRoster } from '../src/rooms/voice.js';
import { bootServer, FAST, join, profile, setTimers, sleep, waitFor, type TestClient } from './helpers.js';

// 머더 미스터리 대화 방식 (사용자 2026-11-24): ① 음성 ② 음성 채팅 ③ 일반 채팅.
// 음성은 브라우저끼리 직접 연결하고 서버는 연결 신호만 중계한다. 조사 중엔 같은 장소끼리만.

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

/** 'voicePeers'·'rtcSignal' 도 기록한다 (helpers 의 join 은 듣지 않는 메시지) */
async function joinV(roomId: string, opts: Record<string, unknown>): Promise<TestClient> {
  const c = await join(ts, roomId, opts);
  for (const type of ['voicePeers', 'rtcSignal']) c.room.onMessage(type, (data: unknown) => c.log.push({ type, data }));
  return c;
}

async function makeFull(n: number, over: Record<string, unknown> = {}) {
  const opts = { ...base, ...over };
  const room: any = await ts.createRoom('mafia', opts);
  const all: TestClient[] = [await joinV(room.roomId, { ...opts, ...profile('방장') })];
  for (let i = 1; i < n; i++) all.push(await joinV(room.roomId, { ...opts, ...profile(`손님${i}`) }));
  await waitFor(() => room.state.seats.length === n);
  return { room, host: all[0]!, all };
}

const last = (c: TestClient) => (c.of('mview') as MysteryView[]).at(-1);
const peers = (c: TestClient) => (c.of('voicePeers') as { peers: string[] }[]).at(-1)?.peers;
const signals = (c: TestClient) => c.of('rtcSignal') as { from: string; kind: string; data: any }[];
const OFFER = { type: 'offer', sdp: 'v=0\r\n' };

/** 방장 시작 → 대본 읽기 → 오프닝 → 조사까지 */
async function toInvestigate(host: TestClient, all: TestClient[]) {
  host.send('start');
  await waitFor(() => all.every((c) => last(c)?.phase === 'reading'), 5000, 'reading');
  for (const c of all) c.send('ready');
  await waitFor(() => all.every((c) => last(c)?.phase === 'opening'), 5000, 'opening');
  for (const c of all) c.send('ready');
  await waitFor(() => all.every((c) => last(c)?.phase === 'investigate'), 5000, 'investigate');
}

describe('talk mode setting', () => {
  it('defaults to text chat and is listed in the room state', async () => {
    const room: any = await ts.createRoom('mafia', base);
    expect(room.state.talkMode).toBe('text');
  });

  it('the host picks one of the three when creating; anything else is refused', async () => {
    for (const mode of ['voice', 'voiceChat', 'text']) {
      const room: any = await ts.createRoom('mafia', { ...base, talkMode: mode });
      expect(room.state.talkMode).toBe(mode);
    }
    await expect(ts.createRoom('mafia', { ...base, talkMode: 'video' })).rejects.toThrow();
  });

  it('the host can change it in the lobby (alone or with other settings); guests cannot', async () => {
    const { room, host, all } = await makeFull(2);
    host.send('setRoom', { talkMode: 'voice' });
    await waitFor(() => room.state.talkMode === 'voice');
    host.send('setRoom', { talkMode: 'voiceChat', name: '큰 저택' });
    await waitFor(() => room.state.talkMode === 'voiceChat');
    expect(room.state.name).toBe('큰 저택');
    host.send('setRoom', { talkMode: 'shout' });
    await waitFor(() => host.errors().includes('invalid_payload'));
    // 다른 설정이 틀리면 대화 방식도 바뀌지 않는다
    host.send('setRoom', { talkMode: 'text', capacity: 99 });
    await waitFor(() => host.errors().filter((e) => e === 'invalid_payload').length === 2);
    expect(room.state.talkMode).toBe('voiceChat');
    all[1]!.send('setRoom', { talkMode: 'text' });
    await waitFor(() => all[1]!.errors().length === 1);
    expect(room.state.talkMode).toBe('voiceChat');
  });

  it('cannot be changed once the game has started', async () => {
    const { room, host } = await makeFull(4, { talkMode: 'voice' });
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    host.send('setRoom', { talkMode: 'text' });
    await waitFor(() => host.errors().includes('game_started'));
    expect(room.state.talkMode).toBe('voice');
  });

  it('a mafia room has no talk modes', async () => {
    const opts = { name: '마을', visibility: 'public', mode: 'classic', capacity: 6 };
    const room: any = await ts.createRoom('mafia', opts);
    const host = await join(ts, room.roomId, { ...opts, ...profile('방장') });
    host.send('setRoom', { talkMode: 'voice' });
    await waitFor(() => host.errors().includes('invalid_payload'));
    expect(room.state.talkMode).toBe('text');
  });
});

describe('voice signaling relay', () => {
  it('in the lobby and in non-voice rooms nobody is told to connect', async () => {
    const { host, all } = await makeFull(4, { talkMode: 'voiceChat' });
    await toInvestigate(host, all);
    await sleep(50);
    for (const c of all) expect(c.of('voicePeers')).toEqual([]);
    host.send('rtcSignal', { to: all[1]!.seatId(), kind: 'offer', data: OFFER });
    await sleep(80);
    expect(signals(all[1]!)).toEqual([]);
  });

  it('after start (배역 고르기·대본 읽기): everyone hears everyone; signals are relayed with the sender id', async () => {
    const { host, all } = await makeFull(4, { talkMode: 'voice' });
    host.send('start');
    await waitFor(() => all.every((c) => peers(c)?.length === 3), 5000, 'peers');
    const ids = all.map((c) => c.seatId());
    expect(peers(host)).toEqual(ids.filter((id) => id !== ids[0]).sort());
    host.send('rtcSignal', { to: ids[1], kind: 'offer', data: OFFER });
    await waitFor(() => signals(all[1]!).length === 1, 5000, 'offer');
    expect(signals(all[1]!)[0]).toEqual({ from: ids[0], kind: 'offer', data: OFFER });
    all[1]!.send('rtcSignal', { to: ids[0], kind: 'ice', data: [{ candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0 }] });
    await waitFor(() => signals(host).length === 1, 5000, 'ice');
    expect(signals(host)[0]!.kind).toBe('ice');
    // 모양이 틀린 신호는 거절
    host.send('rtcSignal', { to: ids[1], kind: 'offer', data: { type: 'answer', sdp: 'x' } });
    await waitFor(() => host.errors().includes('invalid_payload'));
  });

  it('investigate: only people at the same place are peers; signals across places are dropped; moving reconnects', async () => {
    setTimers({ ...FAST, secondMs: 1_000 });
    const { host, all } = await makeFull(4, { talkMode: 'voice' });
    await toInvestigate(host, all);
    const ids = all.map((c) => c.seatId());
    // 장소를 고르기 전에는 들릴 사람이 없다
    await waitFor(() => all.every((c) => peers(c)?.length === 0), 5000, 'no place yet');
    host.send('move', { locationId: 'study' });
    all[1]!.send('move', { locationId: 'study' });
    all[2]!.send('move', { locationId: 'parlor' });
    all[3]!.send('move', { locationId: 'parlor' });
    await waitFor(() => peers(host)?.length === 1 && peers(all[2]!)?.length === 1, 5000, 'place peers');
    expect(peers(host)).toEqual([ids[1]]);
    expect(peers(all[1]!)).toEqual([ids[0]]);
    expect(peers(all[2]!)).toEqual([ids[3]]);
    // 다른 장소 사람에게 보낸 신호는 중계하지 않는다
    host.send('rtcSignal', { to: ids[2], kind: 'offer', data: OFFER });
    host.send('rtcSignal', { to: ids[1], kind: 'offer', data: OFFER });
    await waitFor(() => signals(all[1]!).length === 1, 5000, 'same place');
    await sleep(80);
    expect(signals(all[2]!)).toEqual([]);
    // 응접실로 옮기면: 서재 사람과는 끊고 응접실 사람들과 새로 연결
    all[1]!.send('move', { locationId: 'parlor' });
    await waitFor(() => peers(all[1]!)?.length === 2, 5000, 'moved');
    expect(peers(all[1]!)).toEqual([ids[2], ids[3]].sort());
    expect(peers(host)).toEqual([]);
    expect(peers(all[2]!)).toEqual([ids[1], ids[3]].sort());
  }, 20_000);

  it('discuss: everyone is a peer again; a dropped player leaves the peer lists', async () => {
    setTimers({ ...FAST, secondMs: 1_000 });
    const { room, host, all } = await makeFull(4, { talkMode: 'voice' });
    await toInvestigate(host, all);
    for (const [i, c] of all.entries()) c.send('move', { locationId: i < 2 ? 'study' : 'parlor' });
    await waitFor(() => peers(host)?.length === 1, 5000, 'split');
    // 조사 시간을 기다리지 않고 토론으로 넘긴다
    const session: any = (room as any).session;
    session.apply({ type: 'timeout' });
    await waitFor(() => all.every((c) => peers(c)?.length === 3), 5000, 'all again');
    await all[3]!.room.leave(true);
    await waitFor(() => peers(host)?.length === 2, 5000, 'left');
    expect(peers(host)).not.toContain(all[3]!.seatId);
  }, 20_000);
});

describe('voice helpers', () => {
  it('parseSignal keeps only the expected shape', () => {
    expect(parseSignal({ to: 'a', kind: 'answer', data: { type: 'answer', sdp: 's', extra: 1 } })).toEqual({ to: 'a', kind: 'answer', data: { type: 'answer', sdp: 's' } });
    expect(parseSignal({ to: 'a', kind: 'ice', data: [] })).toBeNull();
    expect(parseSignal({ to: 'a', kind: 'ice', data: [{ candidate: 1 }] })).toBeNull();
    expect(parseSignal({ to: 'a', kind: 'offer', data: { type: 'offer', sdp: 'x'.repeat(20_001) } })).toBeNull();
    expect(parseSignal({ to: 'a', kind: 'bye', data: {} })).toBeNull();
    expect(parseSignal({ kind: 'offer', data: OFFER })).toBeNull();
  });

  it('talkModeChange tells whether other settings came along', () => {
    expect(talkModeChange(true, { talkMode: 'voice' })).toEqual({ ok: true, mode: 'voice', rest: false });
    expect(talkModeChange(true, { talkMode: 'voice', name: 'x' })).toEqual({ ok: true, mode: 'voice', rest: true });
    expect(talkModeChange(true, { name: 'x' })).toEqual({ ok: true, mode: undefined, rest: true });
    expect(talkModeChange(false, { talkMode: 'voice' })).toEqual({ ok: false, code: 'invalid_payload' });
  });

  it('VoiceRoster sends only changes, and resends on demand', () => {
    const r = new VoiceRoster();
    const sent: [string, string[]][] = [];
    const send = (id: string, p: string[]) => sent.push([id, p]);
    let map: Record<string, string[]> = { a: [], b: [] };
    r.sync(['a', 'b'], (id) => map[id]!, send);
    expect(sent).toEqual([]);
    map = { a: ['b'], b: ['a'] };
    r.sync(['a', 'b'], (id) => map[id]!, send);
    r.sync(['a', 'b'], (id) => map[id]!, send);
    expect(sent).toEqual([['a', ['b']], ['b', ['a']]]);
    r.sync(['a', 'b'], (id) => map[id]!, send, 'a');
    expect(sent.at(-1)).toEqual(['a', ['b']]);
    map = { a: [], b: [] };
    r.sync(['a', 'b'], (id) => map[id]!, send);
    expect(sent.slice(-2)).toEqual([['a', []], ['b', []]]);
  });
});
