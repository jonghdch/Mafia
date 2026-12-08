import { defineRoom, defineServer, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { limits } from './config.js';
import type express from 'express';
import { MafiaRoom, ROOM_NAME } from './rooms/MafiaRoom.js';
import { PRESENCE_ROOM, PresenceRoom } from './rooms/PresenceRoom.js';
import type { RoomListing } from './protocol.js';
import { scenarioCards } from './mystery/scenarios.js';
import { getReplayStore, setReplayStore, type ReplayStore } from './replay/ReplayStore.js';
import { setAccountStore, type AccountStore } from './auth/AccountStore.js';
import { accountForToken, registerAuthRoutes } from './auth/routes.js';

async function listings() {
  const rooms = await matchMaker.query({ name: ROOM_NAME });
  return rooms.filter((r) => r.metadata && typeof r.metadata.code === 'string');
}

const REPLAY_PAGE = 20;
const positiveInt = (v: unknown): number | null =>
  typeof v === 'string' && /^[1-9]\d{0,14}$/.test(v) ? Number(v) : null;
const profileParam = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null);

export function registerRoutes(app: express.Application, store: () => ReplayStore = getReplayStore) {
  registerAuthRoutes(app);

  // 내가 한 게임만. 계정이 없으므로 프로필 ID 가 열쇠다
  app.get('/api/replays', (req, res) => {
    const profile = profileParam(req.query.profile);
    const { outcome, kind, before, limit } = req.query;
    const lim = limit === undefined ? REPLAY_PAGE : positiveInt(limit);
    const bef = before === undefined ? undefined : positiveInt(before);
    if (!profile || lim === null || bef === null || (outcome !== undefined && outcome !== 'win' && outcome !== 'loss') || (kind !== undefined && kind !== 'mafia' && kind !== 'story')) {
      res.status(400).json({ error: 'bad_request' });
      return;
    }
    const size = Math.min(lim, REPLAY_PAGE);
    try {
      const rows = store().list(profile, { outcome, kind, before: bef, limit: size + 1 });
      res.json({ items: rows.slice(0, size), more: rows.length > size });
    } catch (e) {
      console.error('replay: list failed', e);
      res.status(500).json({ error: 'server_error' });
    }
  });

  app.get('/api/replays/:id', (req, res) => {
    const profile = profileParam(req.query.profile);
    const id = positiveInt(req.params.id);
    if (!profile || id === null) {
      res.status(400).json({ error: 'bad_request' });
      return;
    }
    try {
      const replay = store().get(id, profile);
      if (!replay) {
        res.status(404).json({ error: 'not_found' });
        return;
      }
      res.json(replay);
    } catch (e) {
      console.error('replay: get failed', e);
      res.status(500).json({ error: 'server_error' });
    }
  });

  // 머더 미스터리 이야기 카드 (공개 정보만)
  app.get('/api/scenarios', (_req, res) => {
    res.json(scenarioCards());
  });

  app.get('/api/rooms', async (_req, res) => {
    // 불러온 방은 원래 멤버만 들어오므로 목록에서 뺀다
    const out: RoomListing[] = (await listings()).filter((r) => !(r.metadata as RoomListing).resume).map((r) => {
      const m = r.metadata as RoomListing;
      return {
        code: m.code,
        name: m.name,
        visibility: m.visibility,
        mode: m.mode,
        kind: m.kind ?? 'mafia',
        story: m.story ?? '',
        theme: m.theme,
        players: m.players,
        capacity: m.capacity,
        status: m.status,
        spectators: m.spectators ?? 0,
        spectatorMax: m.spectatorMax ?? limits.spectatorMax,
        host: m.host ?? '',
      };
    });
    res.json(out);
  });

  app.get('/api/rooms/:code', async (req, res) => {
    const code = String(req.params.code).toUpperCase();
    const room = (await listings()).find((r) => (r.metadata as RoomListing).code === code);
    if (!room) {
      res.status(404).json({ error: 'room_not_found' });
      return;
    }
    const m = room.metadata as RoomListing;
    // 관전 자리가 남았는지도 준다: 정원이 찬 방은 입장 화면이 [관전하기] 를 앞세운다 (사용자 2026-10-23)
    res.json({
      roomId: room.roomId,
      visibility: m.visibility,
      status: m.status,
      players: m.players,
      capacity: m.capacity,
      spectators: m.spectators ?? 0,
      spectatorMax: m.spectatorMax ?? limits.spectatorMax,
      // 이어 하는 방일 때만 (사용자 2026-12-08)
      ...(m.resume ? { resume: true } : {}),
    });
  });

  // 내가 참가했던, 멈춘 채 저장된 머더 미스터리 판 (사용자 2026-12-08 "불러오기로 멤버 다시 모이면 재개")
  app.get('/api/saved', (req, res) => {
    const profile = profileParam(req.query.profile);
    if (!profile) {
      res.status(400).json({ error: 'bad_request' });
      return;
    }
    // 로그인했으면 다른 기기에서 저장한 판도 계정으로 찾는다 (사용자 2026-12-08 "로그인 해도 되게 해야지")
    const h = req.headers.authorization;
    const token = typeof h === 'string' && h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    const account = token && token.length <= 200 ? accountForToken(token) : null;
    try {
      res.json(store().listSaved({ profileId: profile, accountCode: account?.code ?? null }));
    } catch (e) {
      console.error('saved: list failed', e);
      res.status(500).json({ error: 'server_error' });
    }
  });
}

/** Build (not start) the game server. `.env` is loaded by index.ts only, so tests never see a key. */
export function createServer(opts: { replays?: ReplayStore; accounts?: AccountStore } = {}) {
  if (opts.replays) setReplayStore(opts.replays);
  if (opts.accounts) setAccountStore(opts.accounts);
  return defineServer({
    rooms: { [ROOM_NAME]: defineRoom(MafiaRoom), [PRESENCE_ROOM]: defineRoom(PresenceRoom) },
    transport: new WebSocketTransport({ maxPayload: limits.messageMaxBytes }),
    express: (app) => registerRoutes(app),
    greet: false,
  });
}
