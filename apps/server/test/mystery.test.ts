import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ColyseusTestServer } from '@colyseus/testing/TestServer';
import type { MysteryView } from '@mafia/engine';
import { getScenario, scenarioCards } from '../src/mystery/scenarios.js';
import { getReplayStore } from '../src/replay/ReplayStore.js';
import { createHash } from 'node:crypto';
import { createMemoryAccountStore, setAccountStore } from '../src/auth/AccountStore.js';
import { bootServer, FAST, join, joinError, profile, setTimers, sleep, waitFor, type TestClient } from './helpers.js';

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

async function makeRoom(over: Record<string, unknown> = {}) {
  const opts = { ...base, ...over };
  const room: any = await ts.createRoom('mafia', opts);
  const host = await join(ts, room.roomId, { ...opts, ...profile('방장') });
  return { room, host };
}

const mviews = (c: TestClient) => c.of('mview') as MysteryView[];
const last = (c: TestClient) => mviews(c).at(-1);

/** 머더 미스터리는 사람만 (사용자 2026-10-23). 방장 + 손님 (n-1) 명으로 자리를 채운다 */
async function makeFull(n: number, over: Record<string, unknown> = {}) {
  const { room, host } = await makeRoom(over);
  const opts = { ...base, ...over };
  const guests: TestClient[] = [];
  for (let i = 1; i < n; i++) guests.push(await join(ts, room.roomId, { ...opts, ...profile(`손님${i}`) }));
  await waitFor(() => room.state.seats.length === n);
  return { room, host, guests, all: [host, ...guests] };
}

/** 지목 답: 저택 범인(집사, 사용자 2026-12-08 고정)의 동기·수단·수법을 맞힌 답 */
const ANSWER = { motive: '은식기 횡령이 들킬까 봐', means: '수면제', method: '약 봉지에 수면제를 빻아 넣었다' };

/** 사람 자리 하나를 매 단계 간단히 움직인다: 준비 · 서재로 이동 · (방장이면) 마지막 토론에서 결론 · 첫 후보 지목 */
async function drive(c: TestClient, { host = false } = {}) {
  let key = '';
  for (;;) {
    const v = last(c);
    if (v?.phase === 'ended') return;
    if (v) {
      const me = v.players.find((p) => p.id === v.viewerId)!;
      const k = `${v.phase}|${v.round}|${v.moved.length}`;
      if (k !== key) {
        key = k;
        if (v.phase === 'reading' || v.phase === 'opening' || (v.phase === 'discuss' && !v.lastRound)) c.send('ready');
        if (v.phase === 'discuss' && v.lastRound && host) c.send('conclude');
        if (v.phase === 'investigate' && !v.moved.includes(me.id)) c.send('move', { locationId: 'study' });
        if (v.phase === 'accuse' && !v.voted.includes(me.id)) {
          const pool = v.players.map((p) => p.id).filter((id) => id !== me.id);
          // 범인 쪽이 아니면 동기·수단·수법을 적는다 (사용자 2026-11-17)
          const writes = !v.you!.culprit && !v.you!.accomplice;
          c.send('accuse', { targetId: pool[0], ...(writes ? { answer: ANSWER } : {}) });
        }
      }
    }
    await sleep(20);
  }
}

describe('setRoom on a mystery room', () => {
  // 저택은 늘 5명 (사용자 2026-11-26 "무조건 5명이서 할 수 있게"): 4명·6명으로 바꿀 수 없다
  it('capacity stays at the story count and times cannot be set', async () => {
    const { room, host } = await makeRoom();
    host.send('setRoom', { capacity: 6 });
    await waitFor(() => host.errors().includes('invalid_payload'));
    host.send('setRoom', { capacity: 4 });
    await waitFor(() => host.errors().filter((c) => c === 'invalid_payload').length === 2);
    host.send('setRoom', { nightSec: 60 });
    await waitFor(() => host.errors().filter((c) => c === 'invalid_payload').length === 3);
    host.send('setRoom', { mode: 'classic' });
    await waitFor(() => host.errors().filter((c) => c === 'invalid_payload').length === 4);
    host.send('setRoom', { capacity: 5, name: '큰 저택' });
    await waitFor(() => room.state.name === '큰 저택');
    expect(room.state.capacity).toBe(5);
    expect(room.state.name).toBe('큰 저택');
  });
});

describe('scenario files', () => {
  it('loads the mansion and lists only public card info', () => {
    expect(getScenario('test-mansion')?.title).toBe('저택 살인사건');
    const card = scenarioCards().find((c) => c.id === 'test-mansion')!;
    expect(card).toEqual({
      id: 'test-mansion',
      title: '저택 살인사건',
      theme: { id: 'mansion', label: '저택' },
      summary: expect.any(String),
      players: { min: 5, max: 5 },
      test: false,
    });
    // 테스트용 표시를 뺐다 (사용자 2026-12-08 "테스트용 표시 빼")
    expect(card.summary).not.toMatch(/테스트/);
  });

  // 작가 기획서대로 다시 쓴 저택 (사용자 2026-12-08): 범인은 집사 고정, 단서 21장은 장소마다 숨은 자리 하나
  it('the mansion has one fixed culprit (the butler) and 21 clues, one spot each', () => {
    const story = getScenario('test-mansion')!;
    expect(story.culprits.map((c) => c.roleId)).toEqual(['butler']);
    expect(story.roles.filter((r) => r.side === 'candidate').map((r) => r.id)).toEqual(['butler']);
    expect(story.roles.map((r) => r.name)).toEqual(['정원사', '집사', '손자', '요리사', '주치의']);
    expect(story.clues).toHaveLength(21);
    for (const c of story.clues) {
      expect(c.locations).toHaveLength(1);
      expect(c.cases).toBeUndefined();
    }
    const perPlace = Object.fromEntries(story.map.locations.map((l) => [l.id, story.clues.filter((c) => c.locations[0] === l.id).length]));
    expect(perPlace).toEqual({ study: 5, parlor: 3, bedroom: 4, kitchen: 3, cellar: 3, garden: 3 });
  });
});

// 머더 미스터리는 사람만 (사용자 2026-12-08 "ai 플레이어로 안 넣기로 했잖아"). 서버 테스트는 MYSTERY_AI=1 로 AI 를 쓰므로 여기서만 끈다
describe('mystery rooms are humans-only on a real server', () => {
  it('refuses AI seats and tells the web to hide [AI 넣기]', async () => {
    const before = process.env.MYSTERY_AI;
    delete process.env.MYSTERY_AI;
    try {
      const { room, host } = await makeRoom();
      expect(room.state.aiAllowed).toBe(false);
      host.send('setAiSeats', 2);
      await waitFor(() => host.errors().includes('humans_only'), 5000, 'refused');
      expect(room.state.seats.length).toBe(1);
    } finally {
      process.env.MYSTERY_AI = before;
    }
  });
});

describe('mystery room', () => {
  it('refuses an unknown story or a capacity outside the story range', async () => {
    await expect(ts.createRoom('mafia', { ...base, scenarioId: 'nope' })).rejects.toThrow();
    await expect(ts.createRoom('mafia', { ...base, capacity: 7 })).rejects.toThrow();
    await expect(ts.createRoom('mafia', { ...base, capacity: 4 })).rejects.toThrow();
  });

  it('lists as a mystery room with the story title', async () => {
    const { room } = await makeRoom();
    await waitFor(() => room.state.kind === 'mystery');
    expect(room.state.story).toBe('저택 살인사건');
    expect(room.state.mode).toBe('mystery');
  });

  // 머더 미스터리도 AI 를 넣을 수 있다 (사용자 2026-10-23 "머더 미스터리에 ai 넣을 수 있게 해봐")
  it('AI seats are allowed; the game runs to the end and AI seats search by written actions too', async () => {
    const { room, host } = await makeRoom();
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    await drive(host, { host: true });
    expect(last(host)!.result!.scores).toHaveLength(5);
    const bots = (room.state.seats.toJSON() as any[]).filter((x) => x.isAI).map((x) => x.id);
    const searches: { playerId: string; text: string }[] = (room as any).session.snapshot.searches;
    expect(searches.some((x) => bots.includes(x.playerId))).toBe(true);
    expect(host.errors()).toEqual([]);
  }, 20_000);

  it('five people play from reading to the ending with private views', async () => {
    const { room, host, all } = await makeFull(5);
    host.send('start');
    await waitFor(() => all.every((c) => last(c)?.phase === 'reading'), 5000, 'reading');
    const first = last(host)!;
    expect(first.you).not.toBeNull();
    // 내 보기에 남의 비밀은 없다
    const story = getScenario('test-mansion')!;
    const mine = first.you!.roleId;
    for (const r of story.roles) if (r.id !== mine) expect(JSON.stringify(first)).not.toContain(r.secret);
    // 마피아 view 는 오지 않는다
    expect(host.of('view')).toEqual([]);

    await Promise.all(all.map((c, i) => drive(c, { host: i === 0 })));
    const end = last(host)!;
    expect(end.result).not.toBeNull();
    expect(end.result!.scores).toHaveLength(5);
    expect(room.state.phase).toBe('ended');
    // 끝나면 서버가 지목 답을 채점해 다시 보낸다. 범인 쪽이 아닌 사람은 내 답과 맞음·틀림을 본다
    for (const c of all) await waitFor(() => last(c)?.result?.graded === true, 5000, 'graded');
    for (const c of all) {
      const y = last(c)!.you!;
      if (y.culprit || y.accomplice) expect(y.answer).toBeNull();
      else expect(y.answer).toEqual({ ...ANSWER, marks: { motive: true, means: true, method: true } });
    }
    for (const c of all) expect(c.errors()).toEqual([]);
  }, 20_000);

  // 버그: 지목 답 채점이 끝나기 전에 방장이 대기실로 돌아가면 채점 결과(점수·EXP)가 버려졌다
  it('the host cannot go back to the lobby until grading is done', async () => {
    const { room, host, all } = await makeFull(5);
    host.send('start');
    await waitFor(() => !!(room as any).session, 5000, 'started');
    const s: any = (room as any).session;
    // 채점이 오래 걸리는 판정기로 바꾸고 판을 끝까지
    const pending: (() => void)[] = [];
    const release = () => pending.splice(0).forEach((f) => f());
    s.answerJudge = () => new Promise((res) => pending.push(() => res({ motive: true, means: true, method: true })));
    await Promise.all(all.map((c, i) => drive(c, { host: i === 0 })));
    expect(s.snapshot.result.graded).toBe(false);
    host.send('backToLobby');
    await waitFor(() => host.errors().includes('grading'), 5000, 'grading refused');
    expect(room.state.phase).toBe('ended');
    release();
    await waitFor(() => s.snapshot.result.graded === true, 5000, 'graded');
    host.send('backToLobby');
    await waitFor(() => room.state.phase === '', 5000, 'lobby');
  }, 20_000);

  // 마지막 토론의 [다음 라운드]·[결론 내리기]는 방장만 (사용자 2026-11-19)
  it('only the host can add a round or conclude', async () => {
    const { room, host, guests } = await makeFull(5);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    const session: any = (room as any).session;
    // 마지막 토론으로 바로 옮긴다
    session.state = { ...session.snapshot, phase: 'discuss', round: 2 };
    guests[0]!.send('conclude');
    guests[0]!.send('addRound');
    await waitFor(() => guests[0]!.errors().filter((e) => e === 'not_host').length === 2, 5000, 'not_host');
    expect(session.snapshot.phase).toBe('discuss');
    host.send('addRound');
    await waitFor(() => session.snapshot.phase === 'investigate', 5000, 'added');
    expect(session.snapshot).toMatchObject({ round: 3, rounds: 3 });
  }, 20_000);

  // 새 조사 방식 (사용자 2026-10-23): 장소를 고르고 행동을 글로. 키가 없는 테스트에서는 숨은 자리 낱말로 판정한다
  it('investigate: an action naming the hidden spot finds the clue; chat goes only to people at the same place', async () => {
    setTimers({ ...FAST, secondMs: 1_000 });
    const { room, host, guests, all } = await makeFull(5);
    host.send('start');
    await waitFor(() => all.every((c) => last(c)?.phase === 'reading'), 5000, 'reading');
    for (const c of all) c.send('ready');
    await waitFor(() => all.every((c) => last(c)?.phase === 'opening'), 5000, 'opening');
    for (const c of all) c.send('ready');
    await waitFor(() => all.every((c) => last(c)?.phase === 'investigate'), 5000, 'investigate');
    const story = getScenario('test-mansion')!;
    const session: any = (room as any).session;
    const placements: Record<string, string> = session.snapshot.setup.placements;
    const [clueId, loc] = Object.entries(placements)[0]!;
    const clue = story.clues.find((c) => c.id === clueId)!;
    const other = story.map.locations.find((l) => l.id !== loc)!.id;
    host.send('move', { locationId: loc });
    guests[0]!.send('move', { locationId: loc });
    guests[1]!.send('move', { locationId: other });
    await waitFor(() => last(host)!.you!.here.length === 1, 5000, 'here');
    host.send('search', { text: `${clue.spots[loc]}을 열어 본다` });
    await waitFor(() => last(host)!.you!.searches.length === 1, 5000, 'judged');
    expect(last(host)!.you!.searches[0]!.clue).toEqual({ id: clueId, text: clue.text });
    host.send('speak', { text: '여기 뭐가 있어요' });
    await waitFor(() => last(guests[0]!)!.messages.some((m) => m.text === '여기 뭐가 있어요'), 5000, 'place chat');
    await sleep(100);
    expect(last(guests[1]!)!.messages.some((m) => m.text === '여기 뭐가 있어요')).toBe(false);
    expect(guests[2]!.errors()).toEqual([]);
    // 아직 장소를 안 고른 사람은 말할 곳이 없다
    guests[2]!.send('speak', { text: '저는요?' });
    await waitFor(() => guests[2]!.errors().includes('not_moved'));
    for (const c of all) expect(c.errors().filter((e) => e !== 'not_moved')).toEqual([]);
  }, 20_000);

  // 소개 줄 수 제한 없음 (사용자 2026-11-25). 모두 [다음으로]를 누르면 조사로
  it('opening: no intro line limit; it moves on once everyone presses next', async () => {
    setTimers({ ...FAST, secondMs: 1_000 });
    const { host, all } = await makeFull(5);
    host.send('start');
    await waitFor(() => all.every((c) => last(c)?.phase === 'reading'), 5000, 'reading');
    for (const c of all) c.send('ready');
    await waitFor(() => last(host)?.phase === 'opening', 5000, 'opening');
    for (const text of ['안녕하세요', '잘 부탁해요', '하나 더']) {
      host.send('speak', { text });
      await sleep(1100);
    }
    await waitFor(() => last(host)!.messages.filter((m) => m.round === 0).length === 3, 5000, 'three lines');
    expect(last(host)!.phase).toBe('opening');
    for (const c of all) c.send('ready');
    await waitFor(() => last(host)?.phase === 'investigate', 5000, 'all ready');
    for (const c of all) expect(c.errors()).toEqual([]);
  }, 20_000);

  // 한 명이 나가면 판이 멈추고, 돌아오면 남은 시간부터 이어 간다 (사용자 2026-12-08 "머더 미스터리는 한 명이 나가면 게임 진행이 멈춰야함")
  it('a player dropping pauses the game; the clock and actions stop until they come back', async () => {
    setTimers({ ...FAST, secondMs: 1_000 });
    const { room, host, guests, all } = await makeFull(5);
    host.send('start');
    await waitFor(() => all.every((c) => last(c)?.phase === 'reading'), 5000, 'reading');
    const before = room.state.deadline - Date.now();
    const g = guests[0]!;
    g.room.reconnection.maxRetries = 0;
    g.room.connection.close(4010);
    await waitFor(() => room.state.paused === true, 5000, 'paused');
    expect(room.state.deadline).toBe(0);
    host.send('ready');
    await waitFor(() => host.errors().includes('paused'), 5000, 'ready refused');
    // 말하기는 멈춤으로 막지 않는다 (대본 읽기에서는 원래 말을 못 해 wrong_phase)
    host.send('speak', { text: '기다려요' });
    await sleep(300);
    expect(host.errors().filter((e) => e === 'paused')).toHaveLength(1);
    expect(room.state.phase).toBe('reading');

    const again: any = await ts.sdk.reconnect(g.room.reconnectionToken);
    for (const t of ['you', 'mview', 'mcast', 'error']) again.onMessage(t, () => {});
    await waitFor(() => room.state.paused === false, 5000, 'resumed');
    const after = room.state.deadline - Date.now();
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThanOrEqual(before);
    expect(after).toBeGreaterThan(before - 5_000);
  }, 20_000);

  it('mafia-only messages are refused in a mystery game', async () => {
    const { host, guests } = await makeFull(5);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading');
    host.send('mafiaTarget', { targetId: guests[0]!.seatId() });
    host.send('setTimes', { nightSec: 30 });
    await waitFor(() => host.errors().length >= 2);
    expect(host.errors()).toEqual(['wrong_mode', 'game_started']);
  });

  // 머더 미스터리는 페르소나 선택을 없앴다 (사용자 2026-11-17)
  it('persona is refused in a mystery game', async () => {
    const { host } = await makeFull(5);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading');
    host.send('persona', { name: '에이다' });
    await waitFor(() => host.errors().includes('wrong_mode'));
    const seat = (host.room.state.seats.toJSON() as any[]).find((x) => x.id === host.seatId());
    expect(seat.personaName).toBe('');
  });

  // 마피아 페르소나도 공개 (사용자 2026-10-24 "공개로 바꿈", 2026-10-19 "본인만 보는 캐릭터"를 뒤집음): 이름·사진만, 직업 확인 때만
  it('mafia: during role reveal a persona name/photo goes on the seat and every view calls me by it', async () => {
    const room: any = await ts.createRoom('mafia', { name: '마피아', visibility: 'public', mode: 'basic', capacity: 5 });
    const host = await join(ts, room.roomId, profile('방장'));
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => room.state.phase === 'role_reveal');
    const photo = 'data:image/png;base64,iVBORw0KGgo=';
    host.send('persona', { name: '에이다', photo, intro: '비밀 소개', personality: '숨길 성격' });
    const seat = () => (room.state.seats.toJSON() as any[]).find((x) => x.id === host.seatId());
    await waitFor(() => seat()?.personaName === '에이다');
    expect(seat().personaPhoto).toBe(photo);
    expect(JSON.stringify(room.state.toJSON())).not.toMatch(/비밀 소개|숨길 성격/);
    // 내 화면·다른 자리(AI 포함) 보기 모두 페르소나 이름
    await waitFor(() => host.views.at(-1)?.players.find((p) => p.id === host.seatId())?.name === '에이다');
    const session = room.session;
    const aiId = room.state.seats.toJSON().find((x: any) => x.isAI).id;
    expect(session.view(aiId).players.find((p: any) => p.id === host.seatId()).name).toBe('에이다');
    // 되돌리면 닉네임
    host.send('persona', null);
    await waitFor(() => seat()?.personaName === '' && session.view(aiId).players.find((p: any) => p.id === host.seatId()).name === '방장');
  });

  // 머피아(범인 쪽 살인)는 없앴다 (사용자 2026-11-17 "범인이 유저를 죽이지는 못하게 하자"). 전에는 murder: true 면 정원 6 아래를 거절했다
  it('an old murder option is ignored: the room keeps the story minimum and has no murder flag', async () => {
    const { room, host } = await makeRoom({ murder: true, capacity: 5 });
    await waitFor(() => room.state.seats.length === 1);
    expect(room.state.minPlayers).toBe(getScenario('test-mansion')!.players.min);
    expect(room.state.toJSON()).not.toHaveProperty('murder');
    host.send('kill');
    await sleep(100);
    expect(room.state.seats.length).toBe(1);
  });
});

// 멈춘 판 저장 → 이어하기 (사용자 2026-12-08 "데이터로 남기고 불러오기로 멤버 다시 모이면 재개", 저장 = 방장 버튼·자동 둘 다, 재개 = 원래 멤버 전원 + 방장 [재개])
describe('saving a paused mystery and resuming it', () => {
  it('the host saves a paused game, then the members gather in a new room and the host resumes it', async () => {
    setTimers({ ...FAST, secondMs: 1_000 });
    const room: any = await ts.createRoom('mafia', base);
    const hp = { ...base, ...profile('방장') };
    const gp = { ...base, ...profile('손님') };
    const host = await join(ts, room.roomId, hp);
    const guest = await join(ts, room.roomId, gp);
    host.send('setAiSeats', 3);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    const seatsBefore = (room.state.seats.toJSON() as any[]).map((s) => s.id);

    // 손님이 끊긴다 → 멈춤 → 방장이 저장하고 닫기
    guest.room.reconnection.maxRetries = 0;
    guest.room.connection.close(4010);
    await waitFor(() => room.state.paused === true, 5000, 'paused');
    const left: number[] = [];
    host.room.onLeave((code: number) => left.push(code));
    host.send('saveGame');
    await waitFor(() => left.length === 1, 5000, 'room closed');
    expect(host.of('closed')).toEqual([{ reason: 'saved' }]);

    const list = getReplayStore().listSaved({ profileId: hp.profileId });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ story: '저택 살인사건', phase: 'reading' });
    expect(getReplayStore().listSaved({ profileId: gp.profileId })).toHaveLength(1);
    expect(getReplayStore().listSaved({ profileId: 'p-stranger' })).toHaveLength(0);

    // 이어하기: 새 방, 원래 자리 그대로. 참가자가 아니면 못 들어온다
    const saveId = list[0]!.id;
    const room2: any = await ts.createRoom('mafia', { ...base, resumeId: saveId, ...hp });
    expect((room2.state.seats.toJSON() as any[]).map((s: any) => s.id)).toEqual(seatsBefore);
    const host2 = await join(ts, room2.roomId, hp);
    expect(await joinError(ts, room2.roomId, { ...base, ...profile('낯선이') })).toBe('not_member');
    host2.send('start');
    await waitFor(() => host2.errors().includes('not_all_back'), 5000, 'needs everyone');
    host2.send('setAiSeats', 2);
    await waitFor(() => host2.errors().includes('resume_locked'), 5000, 'settings locked');
    const guest2 = await join(ts, room2.roomId, gp);
    await waitFor(() => (room2.state.seats.toJSON() as any[]).every((s: any) => s.connected), 5000, 'everyone back');
    host2.send('start');
    await waitFor(() => last(host2)?.phase === 'reading', 5000, 'resumed at reading');
    expect(last(guest2)?.phase).toBe('reading');
    expect(room2.state.deadline).toBeGreaterThan(Date.now());
    expect(getReplayStore().listSaved({ profileId: hp.profileId })).toHaveLength(0);
  }, 20_000);

  // 같은 판을 두 방에서 따로 열지 못한다 / 이어 한 방은 원래 멤버만 (리뷰 2026-12-08)
  it('a save opens in one room only, and that room stays members-only and off the list', async () => {
    setTimers({ ...FAST, secondMs: 1_000 });
    const room: any = await ts.createRoom('mafia', base);
    const hp = { ...base, ...profile('방장') };
    const gp = { ...base, ...profile('손님') };
    const host = await join(ts, room.roomId, hp);
    await join(ts, room.roomId, gp);
    host.send('setAiSeats', 3);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    await host.room.leave(); // 방장이 나가 방이 닫히며 자동 저장
    await waitFor(() => getReplayStore().listSaved({ profileId: hp.profileId }).length === 1 || undefined, 5000, 'saved');
    const saveId = getReplayStore().listSaved({ profileId: hp.profileId })[0]!.id;

    const room2: any = await ts.createRoom('mafia', { ...base, resumeId: saveId, ...hp });
    const host2 = await join(ts, room2.roomId, hp);
    await expect(ts.createRoom('mafia', { ...base, resumeId: saveId, ...gp })).rejects.toThrow(`resume_open:${room2.state.code}`);
    // 되살린 AI 자리 번호와 겹치지 않는다 (잠금 때문에 AI 를 더 넣지는 못하지만 번호는 맞춰 둔다)
    expect((room2.state.seats.toJSON() as any[]).filter((s: any) => s.isAI)).toHaveLength(3);
    const listed = (await ts.http.get('/api/rooms')).data as any[];
    expect(listed.some((r) => r.code === room2.state.code)).toBe(false);
    expect(host2.errors()).toEqual([]);
  }, 20_000);

  // 로그인한 사람은 다른 기기·브라우저(다른 프로필 id)에서도 계정으로 자기 판을 찾아 원래 자리에 앉는다 (사용자 2026-12-08 "로그인 해도 되게 해야지")
  it('a signed-in member finds and resumes the game from another browser by account', async () => {
    setTimers({ ...FAST, secondMs: 1_000 });
    const accounts = createMemoryAccountStore();
    setAccountStore(accounts);
    const id = accounts.create({ loginId: 'saver', email: 'saver@x.io', passwordHash: 'x', createdAt: 0 })!;
    const token = 'tok-saver';
    accounts.addSession(createHash('sha256').update(token).digest('hex'), id, Date.now() + 60_000);

    const room: any = await ts.createRoom('mafia', base);
    const hp = { ...base, ...profile('방장'), token };
    const host = await join(ts, room.roomId, hp);
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    const hostSeat = host.seatId();
    await host.room.leave(); // 닫히며 자동 저장
    await waitFor(() => getReplayStore().listSaved({ profileId: hp.profileId }).length === 1 || undefined, 5000, 'saved');

    // 다른 브라우저: 프로필 id 가 다르다
    const other = { ...base, ...profile('방장'), token };
    const list = (await ts.http.get(`/api/saved?profile=${encodeURIComponent(other.profileId)}`, { headers: { authorization: `Bearer ${token}` } })).data as any[];
    expect(list).toHaveLength(1);
    expect((await ts.http.get(`/api/saved?profile=${encodeURIComponent(other.profileId)}`)).data).toEqual([]);
    const room2: any = await ts.createRoom('mafia', { ...base, resumeId: list[0].id, ...other });
    const me = await join(ts, room2.roomId, other);
    await waitFor(() => me.of('you').length === 1, 5000, 'seated');
    expect(me.of('you')[0]).toEqual({ seatId: hostSeat });
    // 토큰 없이 다른 프로필로는 못 들어온다
    expect(await joinError(ts, room2.roomId, { ...base, ...profile('방장') })).toBe('not_member');
    me.send('start');
    await waitFor(() => last(me)?.phase === 'reading', 5000, 'resumed');
    setAccountStore(undefined);
  }, 20_000);

  // 정식 이야기는 사람만 (state.aiAllowed). AI 자리가 든 예전 판은 이어 열지 않는다 (리뷰 2026-12-08)
  it('refuses to resume a saved game with AI seats when the story is humans-only', async () => {
    setTimers({ ...FAST, secondMs: 1_000 });
    const room: any = await ts.createRoom('mafia', base);
    const hp = { ...base, ...profile('방장') };
    const host = await join(ts, room.roomId, hp);
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    await host.room.leave();
    await waitFor(() => getReplayStore().listSaved({ profileId: hp.profileId }).length === 1 || undefined, 5000, 'saved');
    const saveId = getReplayStore().listSaved({ profileId: hp.profileId })[0]!.id;
    const before = process.env.MYSTERY_AI;
    delete process.env.MYSTERY_AI;
    try {
      await expect(ts.createRoom('mafia', { ...base, resumeId: saveId, ...hp })).rejects.toThrow('invalid_options');
    } finally {
      process.env.MYSTERY_AI = before;
    }
    // 시험용으로 AI 를 연 서버에서는 그대로 열린다
    const room2: any = await ts.createRoom('mafia', { ...base, resumeId: saveId, ...hp });
    expect(room2.state.resumeId).toBe(saveId);
  }, 20_000);

  it('an unfinished game is saved automatically when the room closes', async () => {
    setTimers({ ...FAST, secondMs: 1_000 });
    const room: any = await ts.createRoom('mafia', base);
    const hp = { ...base, ...profile('방장') };
    const host = await join(ts, room.roomId, hp);
    host.send('setAiSeats', 4);
    await waitFor(() => room.state.seats.length === 5);
    host.send('start');
    await waitFor(() => last(host)?.phase === 'reading', 5000, 'reading');
    await host.room.leave();
    await waitFor(() => getReplayStore().listSaved({ profileId: hp.profileId }).length === 1 || undefined, 5000, 'saved on close');
  }, 20_000);
});

