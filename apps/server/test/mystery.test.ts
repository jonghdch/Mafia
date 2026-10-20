import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ColyseusTestServer } from '@colyseus/testing/TestServer';
import type { MysteryView } from '@mafia/engine';
import { getScenario, scenarioCards } from '../src/mystery/scenarios.js';
import { bootServer, FAST, join, profile, setTimers, sleep, waitFor, type TestClient } from './helpers.js';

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

const base = { name: '저택', visibility: 'public', kind: 'mystery', scenarioId: 'test-mansion', match: 'team', difficulty: 'normal', capacity: 4 };

async function makeRoom(over: Record<string, unknown> = {}) {
  const opts = { ...base, ...over };
  const room: any = await ts.createRoom('mafia', opts);
  const host = await join(ts, room.roomId, { ...opts, ...profile('방장') });
  return { room, host };
}

const mviews = (c: TestClient) => c.of('mview') as MysteryView[];
const last = (c: TestClient) => mviews(c).at(-1);

describe('setRoom on a mystery room', () => {
  it('capacity stays inside the story range and times cannot be set', async () => {
    const { room, host } = await makeRoom();
    host.send('setRoom', { capacity: 7 });
    await waitFor(() => host.errors().includes('invalid_payload'));
    host.send('setRoom', { nightSec: 60 });
    await waitFor(() => host.errors().filter((c) => c === 'invalid_payload').length === 2);
    host.send('setRoom', { mode: 'classic' });
    await waitFor(() => host.errors().filter((c) => c === 'invalid_payload').length === 3);
    host.send('setRoom', { capacity: 6, name: '큰 저택' });
    await waitFor(() => room.state.capacity === 6);
    expect(room.state.name).toBe('큰 저택');
  });
});

describe('scenario files', () => {
  it('loads the test mansion and lists only public card info', () => {
    expect(getScenario('test-mansion')?.title).toBe('테스트 저택');
    const card = scenarioCards().find((c) => c.id === 'test-mansion')!;
    expect(card).toEqual({
      id: 'test-mansion',
      title: '테스트 저택',
      theme: { id: 'mansion', label: '저택' },
      summary: expect.any(String),
      players: { min: 4, max: 6 },
      hard: true,
      test: true,
    });
  });
});

describe('mystery room', () => {
  it('refuses an unknown story, a capacity outside the story range, or a bad match type', async () => {
    await expect(ts.createRoom('mafia', { ...base, scenarioId: 'nope' })).rejects.toThrow();
    await expect(ts.createRoom('mafia', { ...base, capacity: 7 })).rejects.toThrow();
    await expect(ts.createRoom('mafia', { ...base, match: 'duel' })).rejects.toThrow();
  });

  it('lists as a mystery room with the story title', async () => {
    const { room } = await makeRoom();
    await waitFor(() => room.state.kind === 'mystery');
    expect(room.state.story).toBe('테스트 저택');
    expect(room.state.mode).toBe('mystery');
  });

  it('a test story allows AI seats; the game runs from reading to the ending with private views', async () => {
    const { room, host } = await makeRoom();
    host.send('setAiSeats', 3);
    await waitFor(() => room.state.seats.length === 4);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    const first = last(host)!;
    expect(first.you).not.toBeNull();
    // 내 보기에 남의 비밀은 없다
    const story = getScenario('test-mansion')!;
    const mine = first.you!.roleId;
    for (const r of story.roles) if (r.id !== mine) expect(JSON.stringify(first)).not.toContain(r.secret);
    // 마피아 view 는 오지 않는다
    expect(host.of('view')).toEqual([]);

    // 사람 자리는 매 단계에서 간단히 움직인다
    let key = '';
    for (;;) {
      const v = last(host)!;
      if (v.phase === 'ended') break;
      const k = `${v.phase}|${v.round}|${v.moved.length}|${v.you?.hideDecided}`;
      if (k !== key) {
        key = k;
        if (v.phase === 'reading' || v.phase === 'opening' || v.phase === 'discuss') host.send('ready');
        if (v.phase === 'investigate' && !v.moved.includes(v.viewerId!)) host.send('move', { locationId: 'study' });
        if (v.phase === 'investigate' && v.moved.includes(v.viewerId!) && (v.you!.culprit || v.you!.accomplice) && !v.you!.hideDecided) {
          host.send('hide', { clueId: null });
        }
        if ((v.phase === 'accuse' || v.phase === 'revote') && !v.voted.includes(v.viewerId!)) {
          const pool = (v.accuse.candidates ?? v.players.map((p) => p.id)).filter((id) => id !== v.viewerId);
          host.send('accuse', { targetId: pool[0] });
        }
      }
      await sleep(20);
    }
    const end = last(host)!;
    expect(end.result).not.toBeNull();
    expect(end.result!.scores).toHaveLength(4);
    expect(room.state.phase).toBe('ended');
    expect(host.errors()).toEqual([]);
  }, 20_000);

  // 소개는 한 사람당 두 줄, 모두 두 줄을 쓰면 바로 조사로 (사용자 2026-10-20)
  it('opening: AI seats write two intro lines each and wait; once everyone has two lines it moves on', async () => {
    setTimers({ ...FAST, secondMs: 1_000, aiSpeakMs: 50 });
    const { room, host } = await makeRoom();
    host.send('setAiSeats', 3);
    await waitFor(() => room.state.seats.length === 4);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    host.send('ready');
    await waitFor(() => last(host)?.phase === 'opening', 5000, 'opening');
    const bots = last(host)!.players.filter((p) => p.isAI).map((p) => p.id);
    await waitFor(() => bots.every((id) => last(host)!.messages.filter((m) => m.playerId === id).length === 2), 5000, 'bot intros');
    expect(last(host)!.phase).toBe('opening');
    host.send('speak', { text: '안녕하세요' });
    await waitFor(() => last(host)!.you!.introLeft === 1, 5000, 'first line');
    await sleep(1100);
    host.send('speak', { text: '잘 부탁해요' });
    await waitFor(() => last(host)?.phase === 'investigate', 5000, 'auto advance');
    expect(host.errors()).toEqual([]);
  }, 20_000);

  it('mafia-only messages are refused in a mystery game', async () => {
    const { room, host } = await makeRoom();
    host.send('setAiSeats', 3);
    await waitFor(() => room.state.seats.length === 4);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading');
    host.send('mafiaTarget', { targetId: 'ai1' });
    host.send('setTimes', { nightSec: 30 });
    await waitFor(() => host.errors().length >= 2);
    expect(host.errors()).toEqual(['wrong_mode', 'game_started']);
  });

  it('persona: during reading a player sets a persona name/photo that everyone sees on the seat; only then', async () => {
    const { room, host } = await makeRoom();
    host.send('setAiSeats', 3);
    await waitFor(() => room.state.seats.length === 4);
    host.send('persona', { name: '에이다' });
    await waitFor(() => host.errors().length === 1);
    expect(host.errors()).toEqual(['not_in_game']);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading');
    const photo = 'data:image/png;base64,iVBORw0KGgo=';
    host.send('persona', { name: '  에이다  ', photo, intro: '비밀 소개', personality: '숨길 성격' });
    const seat = () => (host.room.state.seats.toJSON() as any[]).find((x) => x.id === host.seatId());
    await waitFor(() => seat()?.personaName === '에이다');
    expect(seat().personaPhoto).toBe(photo);
    expect(JSON.stringify(host.room.state.toJSON())).not.toMatch(/비밀 소개|숨길 성격/);
    // 내 프로필로 되돌리기
    host.send('persona', null);
    await waitFor(() => seat()?.personaName === '');
    host.send('persona', { name: '' });
    host.send('persona', { name: 'x'.repeat(30) });
    await waitFor(() => host.errors().length === 3);
    expect(host.errors().slice(1)).toEqual(['invalid_payload', 'invalid_payload']);
  });

  it('persona is refused in a mafia room (personas stay private there)', async () => {
    const room: any = await ts.createRoom('mafia', { name: '마피아', visibility: 'public', mode: 'basic', capacity: 5 });
    const host = await join(ts, room.roomId, profile('방장'));
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    host.send('persona', { name: '에이다' });
    await waitFor(() => host.errors().length === 1);
    expect(host.errors()).toEqual(['wrong_mode']);
  });

  it('머피아: needs capacity 6+, sets the minimum to 6, and a full game with kills runs to the end', async () => {
    await expect(ts.createRoom('mafia', { ...base, murder: true, capacity: 5 })).rejects.toThrow();
    const { room, host } = await makeRoom({ murder: true, capacity: 6 });
    await waitFor(() => room.state.murder === true);
    expect(room.state.minPlayers).toBe(6);
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => host.errors().includes('not_enough_players'));
    host.send('setAiSeats', 5);
    await waitFor(() => room.state.seats.length === 6);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    expect(last(host)!.murder).toBe(true);
    // 사람 자리는 매 단계 간단히: 준비·서재로 이동·(범인이면) 살인 시도·첫 후보 지목
    let key = '';
    for (;;) {
      const v = last(host)!;
      if (v.phase === 'ended') break;
      const me = v.players.find((p) => p.id === v.viewerId)!;
      const k = `${v.phase}|${v.round}|${v.moved.length}|${v.you?.hideDecided}|${me.alive}`;
      if (k !== key && me.alive) {
        key = k;
        if (v.phase === 'reading' || v.phase === 'opening' || v.phase === 'discuss') host.send('ready');
        if (v.phase === 'investigate' && !v.moved.includes(me.id)) host.send('move', { locationId: 'study' });
        if (v.phase === 'investigate' && v.you!.canKill) host.send('kill');
        if ((v.phase === 'accuse' || v.phase === 'revote') && !v.voted.includes(me.id)) {
          const pool = (v.accuse.candidates ?? v.players.filter((p) => p.alive).map((p) => p.id)).filter((id) => id !== me.id);
          host.send('accuse', { targetId: pool[0] });
        }
      }
      if (!me.alive && v.phase === 'discuss') host.send('ready');
      await sleep(20);
    }
    expect(last(host)!.result).not.toBeNull();
    expect(host.errors().filter((e) => e !== 'not_enough_players' && e !== 'dead_actor')).toEqual([]);
  }, 30_000);
});
