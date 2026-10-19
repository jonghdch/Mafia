import net from 'node:net';
import type { PlayerView } from '@mafia/engine';
import { ColyseusTestServer } from '@colyseus/testing/TestServer';
import '@colyseus/testing/Room.ext';
import { timers } from '../src/config.js';
import { createServer } from '../src/server.js';
import { createStubBot } from '../src/ai/stubBot.js';

export const FAST = {
  roleRevealMs: 3_000,
  nightMs: 500,
  morningMs: 30,
  discussionTurnMs: 500,
  voteMs: 500,
  reconnectSeconds: 60,
  lobbyReconnectSeconds: 1,
  aiActMs: 10,
  aiSpeakMs: 10,
};
export const SLOW = { ...FAST, roleRevealMs: 60_000, nightMs: 60_000, morningMs: 60_000, discussionTurnMs: 60_000, voteMs: 60_000 };

export function setTimers(t: typeof FAST) {
  Object.assign(timers, t);
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

export async function bootServer(): Promise<ColyseusTestServer> {
  const server = createServer();
  const port = await freePort();
  await server.listen(port);
  return new ColyseusTestServer(server);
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

const LISTENED = ['you', 'view', 'error', 'kicked', 'inviteToken', 'mafiaChat', 'deadChat', 'privateChats'];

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
    const key = `${v.phase}|${v.day}|${v.currentSpeaker}|${v.messages.length}`;
    if (key === last) return;
    last = key;
    const a = bot.decide(v);
    if (a && !(a instanceof Promise)) {
      const { type, ...rest } = a;
      c.send(type, rest);
    }
  });
}
