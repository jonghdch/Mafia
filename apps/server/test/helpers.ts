import net from 'node:net';
import type { PlayerView } from '@mafia/engine';
import { ColyseusTestServer } from '@colyseus/testing/TestServer';
import '@colyseus/testing/Room.ext';
import { timers } from '../src/config.js';
import { createServer } from '../src/server.js';
import { createMemoryReplayStore, type ReplayStore } from '../src/replay/ReplayStore.js';
import { createStubBot } from '../src/ai/stubBot.js';

// 서버 테스트는 사람 한 둘 + AI 로 머더 미스터리를 돌린다. 실제 서버는 이 값이 없어 사람만 (사용자 2026-12-08)
process.env.MYSTERY_AI ??= '1';

export const FAST = {
  roleRevealMs: 3_000,
  // 참가자 소개(직업 확인·대본 읽기 뒤)는 짧게. 소개 자체를 보는 테스트는 따로 늘린다
  lineupMs: 20,
  // 머더 미스터리 배역 고르기: 짧게 두면 시간이 다 돼 무작위로 정해진다. 고르기 자체를 보는 테스트는 따로 늘린다
  castingMs: 30,
  morningMs: 30,
  voteMs: 300,
  lastWordsMs: 150,
  finalVoteMs: 150,
  // 방 설정의 1초(밤·낮 길이)를 2ms 로 줄인다: 베이직 기본 = 밤 60ms · 토론 300ms
  secondMs: 2,
  reconnectSeconds: 60,
  lobbyReconnectSeconds: 1,
  aiActMs: 10,
  aiSpeakMs: 10,
  aiSpeakJitterMs: 0,
};
export const SLOW = {
  ...FAST,
  roleRevealMs: 60_000, morningMs: 60_000, voteMs: 60_000, lastWordsMs: 60_000, finalVoteMs: 60_000,
  secondMs: 1_000,
};

export function setTimers(t: typeof FAST) {
  Object.assign(timers, t);
}

// 서버는 모든 주소(::)에 붙으므로, 빈 포트도 같은 범위에서 찾아야 다른 프로세스와 겹치지 않는다
async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

export async function bootServer(replays: ReplayStore = createMemoryReplayStore()): Promise<ColyseusTestServer> {
  // 찾은 포트를 그사이 누가 가져가면 한 번 더 찾는다
  for (let attempt = 0; ; attempt++) {
    const server = createServer({ replays });
    try {
      await server.listen(await freePort());
      return new ColyseusTestServer(server);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || attempt >= 2) throw e;
    }
  }
}

export interface Msg {
  type: string;
  data: any;
}
export interface TestClient {
  room: any;
  log: Msg[];
  views: PlayerView[];
  lastView(): PlayerView | undefined;
  errors(): string[];
  of(type: string): any[];
  seatId(): string;
  send(type: string, data?: unknown): void;
}

const LISTENED = ['you', 'replay', 'view', 'mview', 'error', 'kicked', 'inviteToken', 'mafiaChat', 'deadChat', 'privateChats', 'closed', 'inviteSent', 'mcast'];

let n = 0;
export function profile(nickname: string, extra: Record<string, unknown> = {}) {
  return { profileId: `p-${nickname}-${++n}`, nickname, photo: null, ...extra };
}

export async function join(ts: ColyseusTestServer, roomId: string, opts: Record<string, unknown>): Promise<TestClient> {
  const room: any = await ts.sdk.joinById(roomId, opts);
  const log: Msg[] = [];
  for (const type of LISTENED) room.onMessage(type, (data: any) => log.push({ type, data }));
  await room.waitForInitialState();
  const c: TestClient = {
    room,
    log,
    get views() {
      return log.filter((m) => m.type === 'view').map((m) => m.data as PlayerView);
    },
    lastView: () => log.filter((m) => m.type === 'view').map((m) => m.data as PlayerView).at(-1),
    errors: () => log.filter((m) => m.type === 'error').map((m) => m.data.code),
    of: (type) => log.filter((m) => m.type === type).map((m) => m.data),
    seatId: () => {
      const seats = room.state.seats.toJSON() as { id: string; nickname: string; isAI: boolean }[];
      return seats.find((s) => s.nickname === opts.nickname && !s.isAI)!.id;
    },
    send: (type, data) => room.send(type, data),
  };
  return c;
}

export async function waitFor<T>(fn: () => T | undefined | false | null, ms = 10_000, what = 'condition'): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 15));
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function joinError(ts: ColyseusTestServer, roomId: string, opts: Record<string, unknown>): Promise<string> {
  try {
    const r: any = await ts.sdk.joinById(roomId, opts);
    await r.leave();
    return 'no_error';
  } catch (e: any) {
    return String(e?.message ?? e);
  }
}

/** Drives a human seat with the stub bot, once per step, using ONLY that client's own views. */
export function autoPlay(c: TestClient) {
  const bot = createStubBot();
  let last = '';
  c.room.onMessage('view', (v: PlayerView) => {
    const key = `${v.phase}|${v.day}`;
    if (key === last) return;
    last = key;
    const d = bot.decide(v);
    if (d && !(d instanceof Promise)) {
      for (const a of Array.isArray(d) ? d : [d]) {
        const { type, ...rest } = a;
        c.send(type, rest);
      }
    }
  });
}
