import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ColyseusTestServer } from '@colyseus/testing/TestServer';
import type { PlayerView } from '@mafia/engine';
import { GameSession } from '../src/game/GameSession.js';
import type { ReplayLogEntry } from '../src/replay/types.js';
import { timers as defaults } from '../src/config.js';
import { registerRoutes } from '../src/server.js';
import { createMemoryReplayStore, SAVED_TTL_MS, type NewReplay, type ReplayStore } from '../src/replay/ReplayStore.js';
import { autoPlay, bootServer, FAST, join, profile, setTimers, waitFor, type TestClient } from './helpers.js';

const base = { name: '게임방', visibility: 'public', mode: 'basic', theme: 'fog-village', capacity: 5 };

let ts: ColyseusTestServer | undefined;
let store: ReplayStore;
beforeAll(() => {
  setTimers(FAST);
});
afterEach(async () => {
  await ts?.cleanup();
});
afterAll(async () => {
  await ts?.shutdown();
});

/** 사람 3 + AI 2 가 끝까지 한 판. 마피아인 사람은 밤마다 비공개 한 줄을 보낸다. */
async function playGame(s: ReplayStore) {
  ts = await bootServer(s);
  const room: any = await ts.createRoom('mafia', base);
  const profiles = [0, 1, 2].map((i) => profile(`플레이어${i}`));
  const clients: TestClient[] = [];
  for (const p of profiles) clients.push(await join(ts, room.roomId, { ...base, ...p }));
  clients[0]!.send('setAiSeats', 2);
  await waitFor(() => room.state.seats.length === 5);
  for (const c of clients) {
    autoPlay(c);
    let sent = '';
    c.room.onMessage('view', (v: PlayerView) => {
      const key = `${v.phase}|${v.day}`;
      if (v.phase === 'night' && v.you?.role === 'mafia' && sent !== key) {
        sent = key;
        c.send('mafiaChat', { text: `비밀-${v.day}` });
      }
    });
  }
  clients[0]!.send('start');
  await waitFor(() => room.state.phase === 'ended', 45_000, 'game end');
  await waitFor(() => clients.every((c) => c.of('replay').length > 0));
  return { room, clients, profiles };
}

describe('replay recording', () => {
  it('saves exactly one replay and tells each human its number', async () => {
    store = createMemoryReplayStore();
    const { clients, profiles } = await playGame(store);

    const ids = clients.map((c) => c.of('replay')[0].id);
    expect(new Set(ids).size).toBe(1);
    // profileId 는 어느 클라이언트에게도 보이지 않는다
    for (const c of clients) {
      expect(JSON.stringify(c.log)).not.toContain(profiles[1]!.profileId);
      expect(JSON.stringify(c.room.state.toJSON())).not.toContain(profiles[1]!.profileId);
    }

    for (const [i, p] of profiles.entries()) {
      const list = store.list(p.profileId, { limit: 20 });
      expect(list).toHaveLength(1);
      expect(list[0]!.id).toBe(ids[0]);
      expect(list[0]!.players).toBe(5);
      expect(['win', 'loss', 'draw']).toContain(list[0]!.myOutcome);
      expect(store.get(list[0]!.id, p.profileId)!.me).toBe(clients[i]!.seatId());
    }
    expect(store.list('someone-else', { limit: 20 })).toEqual([]);
    expect(store.get(ids[0], 'someone-else')).toBeNull();
    expect(store.get(ids[0] + 1, profiles[0]!.profileId)).toBeNull();
  });

  it('logs phases, nights, votes, private lines and the end', async () => {
    store = createMemoryReplayStore();
    const { clients, profiles } = await playGame(store);
    const id = clients[0]!.of('replay')[0].id;
    const r = store.get(id, profiles[0]!.profileId)!;
    const kinds = new Set(r.log.map((e) => e.kind));
    for (const k of ['phase', 'night', 'vote', 'end']) expect(kinds).toContain(k);
    expect(r.log.at(-1)).toMatchObject({ kind: 'end', result: r.result });
    expect(r.log.find((e) => e.kind === 'phase')).toMatchObject({ phase: 'night', day: 1 });
    expect(r.players).toHaveLength(5);
    expect(r.players.filter((p) => p.isAI)).toHaveLength(2);
    expect(r.players.every((p) => (p.diedDay === null) === (p.death === null))).toBe(true);
    // 사진도 profileId 도 기록에 없다
    expect(JSON.stringify(r)).not.toMatch(/photo|profileId/);
  });

  it('filters by outcome and pages', () => {
    const s = createMemoryReplayStore();
    const rec = (outcome: 'win' | 'loss' | 'draw'): NewReplay => ({
      endedAt: 1, mode: 'basic', visibility: 'public', theme: 'fog-village', result: 'citizens', days: 2,
      players: [{ id: 'h1', name: 'a', isAI: false, role: 'citizen', diedDay: null, death: null }],
      log: [], participants: [{ profileId: 'p', seatId: 'h1', role: 'citizen', outcome }],
    });
    const ids = (['win', 'loss', 'win', 'draw'] as const).map((o) => s.save(rec(o)));
    expect(s.list('p', { limit: 20 }).map((x) => x.id)).toEqual([...ids].reverse());
    expect(s.list('p', { limit: 20, outcome: 'win' }).map((x) => x.id)).toEqual([ids[2], ids[0]]);
    expect(s.list('p', { limit: 20, outcome: 'loss' }).map((x) => x.id)).toEqual([ids[1]]);
    expect(s.list('p', { limit: 2, before: ids[3] }).map((x) => x.id)).toEqual([ids[2], ids[1]]);
  });

  // 사건 일지 탭: 전체 / 일반(마피아) / 스토리(머더 미스터리 등) (사용자 2026-10-22)
  it('filters by kind: mafia = basic/classic, story = everything else', () => {
    const s = createMemoryReplayStore();
    // 머더 미스터리 판 저장은 아직 없다. 엔진 GameMode 밖의 값으로 그 자리를 흉내 낸다
    const rec = (mode: string): NewReplay => ({
      endedAt: 1, mode: mode as NewReplay['mode'], visibility: 'public', theme: 'fog-village', result: 'citizens', days: 2,
      players: [{ id: 'h1', name: 'a', isAI: false, role: 'citizen', diedDay: null, death: null }],
      log: [], participants: [{ profileId: 'p', seatId: 'h1', role: 'citizen', outcome: 'win' }],
    });
    const ids = ['basic', 'mystery', 'classic'].map((m) => s.save(rec(m)));
    expect(s.list('p', { limit: 20, kind: 'mafia' }).map((x) => x.id)).toEqual([ids[2], ids[0]]);
    expect(s.list('p', { limit: 20, kind: 'story' }).map((x) => x.id)).toEqual([ids[1]]);
    expect(s.list('p', { limit: 20 }).map((x) => x.id)).toEqual([...ids].reverse());
  });

  it('keeps the room visibility so the case number can show it', () => {
    const s = createMemoryReplayStore();
    const id = s.save({
      endedAt: 1, mode: 'basic', visibility: 'private', theme: 'fog-village', result: 'mafia', days: 1,
      players: [{ id: 'h1', name: 'a', isAI: false, role: 'citizen', diedDay: null, death: null }],
      log: [], participants: [{ profileId: 'p', seatId: 'h1', role: 'citizen', outcome: 'loss' }],
    });
    expect(s.list('p', { limit: 20 })[0]).toMatchObject({ id, mode: 'basic', visibility: 'private' });
    expect(s.get(id, 'p')).toMatchObject({ mode: 'basic', visibility: 'private' });
  });

  it('keeps the room running when saving fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken: ReplayStore = {
      save: () => {
        throw new Error('disk full');
      },
      list: () => [],
      get: () => null,
      saveGame: () => 0,
      listSaved: () => [],
      getSaved: () => null,
      deleteSaved: () => {},
      pruneSaved: () => 0,
    };
    ts = await bootServer(broken);
    const room: any = await ts.createRoom('mafia', base);
    const clients: TestClient[] = [];
    for (let i = 0; i < 3; i++) clients.push(await join(ts, room.roomId, { ...base, ...profile(`플레이어${i}`) }));
    clients[0]!.send('setAiSeats', 2);
    await waitFor(() => room.state.seats.length === 5);
    for (const c of clients) autoPlay(c);
    clients[0]!.send('start');
    await waitFor(() => room.state.phase === 'ended', 45_000, 'game end');
    await waitFor(() => clients.every((c) => c.lastView()?.phase === 'ended'));
    expect(clients.every((c) => c.of('replay').length === 0)).toBe(true);
    clients[0]!.send('backToLobby');
    await waitFor(() => room.state.phase === '');
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('GameSession log', () => {
  it('records private channel lines in full, with the day, and the night/vote results', () => {
    vi.useFakeTimers();
    try {
      const ids = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
      const t = { ...defaults, roleRevealMs: 1e9, lineupMs: 0, morningMs: 1e9, voteMs: 1e9, lastWordsMs: 1e9, finalVoteMs: 1e9, secondMs: 2 };
      const s = new GameSession(
        { mode: 'classic', seed: 7, players: ids.map((id) => ({ id, name: id, isAI: false })) },
        { publish: () => {}, progress: () => {}, deliverChat: () => {} },
        t, new Map(), new Map(ids.map((id) => [id, id])),
      );
      s.start();
      for (const id of ids) s.act(id, { type: 'ready' });
      const mafia = ids.filter((id) => s.view(id).you!.role === 'mafia');
      const citizens = ids.filter((id) => s.view(id).you!.role === 'citizen');
      s.mafiaSay(mafia[0]!, '습격');
      for (const m of mafia) s.act(m, { type: 'mafiaTarget', targetId: citizens[0]! });
      for (let i = 0; i < 100 && s.snapshot.phase !== 'morning'; i++) vi.advanceTimersByTime(10);
      expect(s.snapshot.phase).toBe('morning');
      s.deadSay(citizens[0]!, '억울해');
      const { log, players } = s.replayData();
      expect(log).toContainEqual({ kind: 'mafia', day: 1, from: mafia[0], text: '습격' });
      expect(log).toContainEqual({ kind: 'dead', day: 1, from: citizens[0], text: '억울해' });
      expect(log).toContainEqual(expect.objectContaining({ kind: 'night', day: 1, mafia: citizens[0], killed: citizens[0] }));
      expect(players.find((p) => p.id === citizens[0])).toMatchObject({ diedDay: 1, death: 'killed' });
      // 밤 기록 다음에 아침 페이즈가 온다
      const i = log.findIndex((e) => e.kind === 'night');
      expect(log[i + 1]).toEqual({ kind: 'phase', day: 1, phase: 'morning' });
    } finally {
      vi.useRealTimers();
    }
  });
});

async function serve(s: ReplayStore) {
  const app = express();
  registerRoutes(app, () => s);
  const srv = await new Promise<Server>((r) => {
    const x = app.listen(0, '127.0.0.1', () => r(x));
  });
  return { srv, url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}` };
}

const one = (profileId: string, over: Partial<NewReplay> = {}): NewReplay => ({
  endedAt: 1000, mode: 'classic', visibility: 'public', theme: 'fog-village', result: 'mafia', days: 3,
  players: [
    { id: 'h1', name: '민지', isAI: false, role: 'mafia', diedDay: null, death: null },
    { id: 'ai1', name: '안개', isAI: true, role: 'citizen', diedDay: 1, death: 'killed' },
  ],
  log: [{ kind: 'end', day: 3, result: 'mafia' }],
  participants: [{ profileId, seatId: 'h1', role: 'mafia', outcome: 'win' }],
  ...over,
});

describe('replay HTTP', () => {
  it('lists my replays with the summary shape', async () => {
    const s = createMemoryReplayStore();
    const id = s.save(one('me'));
    const { srv, url } = await serve(s);
    try {
      const res = await fetch(`${url}/api/replays?profile=me`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        items: [{ id, endedAt: 1000, mode: 'classic', visibility: 'public', theme: 'fog-village', players: 2, days: 3, result: 'mafia', myRole: 'mafia', myOutcome: 'win' }],
        more: false,
      });
      expect(await (await fetch(`${url}/api/replays?profile=me&outcome=loss`)).json()).toEqual({ items: [], more: false });
      expect(((await (await fetch(`${url}/api/replays?profile=me&kind=mafia`)).json()) as { items: unknown[] }).items).toHaveLength(1);
      expect(await (await fetch(`${url}/api/replays?profile=me&kind=story`)).json()).toEqual({ items: [], more: false });
      expect((await fetch(`${url}/api/replays?profile=me&kind=nope`)).status).toBe(400);
      expect(await (await fetch(`${url}/api/replays?profile=other`)).json()).toEqual({ items: [], more: false });
    } finally {
      srv.close();
    }
  });

  it('rejects a bad profile or query with 400', async () => {
    const s = createMemoryReplayStore();
    const id = s.save(one('me'));
    const { srv, url } = await serve(s);
    try {
      for (const q of ['', '?profile=', `?profile=${'x'.repeat(65)}`, '?profile=me&outcome=draw', '?profile=me&before=abc', '?profile=me&limit=0']) {
        const res = await fetch(`${url}/api/replays${q}`);
        expect(res.status, q).toBe(400);
        expect(await res.json()).toEqual({ error: 'bad_request' });
      }
      expect((await fetch(`${url}/api/replays/${id}`)).status).toBe(400);
      expect((await fetch(`${url}/api/replays/abc?profile=me`)).status).toBe(400);
    } finally {
      srv.close();
    }
  });

  it('returns the full replay to a participant and 404 to anyone else', async () => {
    const s = createMemoryReplayStore();
    const id = s.save(one('me'));
    const { srv, url } = await serve(s);
    try {
      const res = await fetch(`${url}/api/replays/${id}?profile=me`);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ id, me: 'h1', myOutcome: 'win', result: 'mafia', days: 3 });
      for (const path of [`${id}?profile=other`, `${id + 99}?profile=me`]) {
        const r = await fetch(`${url}/api/replays/${path}`);
        expect(r.status).toBe(404);
        expect(await r.json()).toEqual({ error: 'not_found' });
      }
    } finally {
      srv.close();
    }
  });

  it('caps the page size at 20 and reports more', async () => {
    const s = createMemoryReplayStore();
    for (let i = 0; i < 25; i++) s.save(one('m', { endedAt: i, participants: [{ profileId: 'm', seatId: 'h1', role: 'mafia', outcome: 'win' }] }));
    const { srv, url } = await serve(s);
    try {
      const page1: any = await (await fetch(`${url}/api/replays?profile=m&limit=100`)).json();
      expect(page1.items).toHaveLength(20);
      expect(page1.more).toBe(true);
      const page2: any = await (await fetch(`${url}/api/replays?profile=m&before=${page1.items.at(-1).id}`)).json();
      expect(page2.items).toHaveLength(5);
      expect(page2.more).toBe(false);
    } finally {
      srv.close();
    }
  });
});

describe('GameSession log (new day flow)', () => {
  const ids = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
  function drive(mode: 'classic' | 'basic') {
    const t = { ...defaults, roleRevealMs: 1e9, lineupMs: 0, morningMs: 5, voteMs: 1e9, lastWordsMs: 100, finalVoteMs: 1e9, secondMs: 1 };
    const s = new GameSession(
      { mode, seed: 7, players: ids.map((id) => ({ id, name: id, isAI: false })) },
      { publish: () => {}, progress: () => {}, deliverChat: () => {} },
      t, new Map(), new Map(ids.map((id) => [id, id])),
    );
    s.start();
    for (const id of ids) s.act(id, { type: 'ready' });
    const until = (p: string) => {
      for (let i = 0; i < 2000 && s.snapshot.phase !== p; i++) vi.advanceTimersByTime(1);
      expect(s.snapshot.phase).toBe(p);
    };
    return { s, until };
  }
  const citizenOf = (s: GameSession) => s.snapshot.players.find((p) => p.role === 'citizen')!.id;

  it('classic: records the new phases, the nominee and each final vote', () => {
    vi.useFakeTimers();
    try {
      const { s, until } = drive('classic');
      until('discussion');
      s.act('p1', { type: 'speak', text: '토론 중' });
      until('vote');
      const nominee = citizenOf(s);
      for (const id of ids) s.act(id, { type: 'castVote', targetId: id === nominee ? null : nominee });
      expect(s.snapshot.phase).toBe('last_words');
      s.act(nominee, { type: 'speak', text: '마지막 말' });
      // 최후의 발언은 시간이 끝나야 넘어간다
      vi.advanceTimersByTime(100);
      expect(s.snapshot.phase).toBe('final_vote');
      const voters = ids.filter((id) => id !== nominee);
      voters.forEach((id, i) => s.act(id, { type: 'finalVote', approve: i < 4 }));
      const { log, players } = s.replayData();
      const phases = log.filter((e) => e.kind === 'phase').map((e) => (e as { phase: string }).phase);
      expect(phases).toEqual(expect.arrayContaining(['night', 'morning', 'free_talk', 'discussion', 'vote', 'last_words', 'final_vote']));
      expect(log).toContainEqual(expect.objectContaining({ kind: 'chat', text: '마지막 말', from: nominee }));
      expect(log).toContainEqual({
        kind: 'vote', day: 1, nominee, executed: null,
        votes: Object.fromEntries(ids.map((id) => [id, id === nominee ? null : nominee])),
      });
      const fv = log.find((e) => e.kind === 'final_vote') as Extract<ReplayLogEntry, { kind: 'final_vote' }>;
      expect(fv).toMatchObject({ day: 1, nominee, approve: 4, reject: 2, executed: nominee });
      expect(fv.votes).toEqual(Object.fromEntries(voters.map((id, i) => [id, i < 4])));
      expect(players.find((p) => p.id === nominee)).toMatchObject({ diedDay: 1, death: 'executed' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('classic: a spared nominee is logged without a death', () => {
    vi.useFakeTimers();
    try {
      const { s, until } = drive('classic');
      until('vote');
      for (const id of ids) s.act(id, { type: 'castVote', targetId: id === 'p3' ? null : 'p3' });
      vi.advanceTimersByTime(100);
      for (const id of ids.filter((x) => x !== 'p3')) s.act(id, { type: 'finalVote', approve: false });
      const { log, players } = s.replayData();
      expect(log).toContainEqual({ kind: 'final_vote', day: 1, nominee: 'p3', votes: expect.any(Object), approve: 0, reject: 6, executed: null });
      expect(players.find((p) => p.id === 'p3')!.death).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('basic: the vote entry carries the executed player and no final_vote exists', () => {
    vi.useFakeTimers();
    try {
      const { s, until } = drive('basic');
      until('vote');
      const target = citizenOf(s);
      for (const id of ids) s.act(id, { type: 'castVote', targetId: id === target ? null : target });
      const { log, players } = s.replayData();
      expect(log.find((e) => e.kind === 'vote')).toMatchObject({ kind: 'vote', day: 1, executed: target });
      expect(log.find((e) => e.kind === 'vote')).not.toHaveProperty('nominee');
      expect(log.some((e) => e.kind === 'final_vote')).toBe(false);
      expect(players.find((p) => p.id === target)).toMatchObject({ diedDay: 1, death: 'executed' });
    } finally {
      vi.useRealTimers();
    }
  });
});

// 저장한 판은 30일 보관 (사용자 2026-12-08)
describe('saved mystery games expire after 30 days', () => {
  it('drops a save older than 30 days from the list and from loading', () => {
    const store = createMemoryReplayStore();
    const seat = { id: 'h1', nickname: '민지', photo: '', isAI: false, personaName: '', personaPhoto: '', aiName: '', aiPhoto: '', profileId: 'p1' };
    const base = { scenarioId: 'test-mansion', story: '저택', talkMode: 'text', phase: 'reading', round: 0, seats: [seat], game: {} };
    const now = Date.now();
    const old = store.saveGame({ ...base, savedAt: now - SAVED_TTL_MS - 1 });
    const fresh = store.saveGame({ ...base, savedAt: now - SAVED_TTL_MS + 60_000 });
    expect(store.listSaved({ profileId: 'p1' }, now).map((g) => g.id)).toEqual([fresh]);
    expect(store.getSaved(old, { profileId: 'p1' }, now)).toBeNull();
    expect(store.getSaved(fresh, { profileId: 'p1' }, now)).not.toBeNull();
  });
});
