import { defineRoom, defineServer, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import type express from 'express';
import { MafiaRoom, ROOM_NAME } from './rooms/MafiaRoom.js';
import type { RoomListing } from './protocol.js';

async function listings() {
  const rooms = await matchMaker.query({ name: ROOM_NAME });
  return rooms.filter((r) => r.metadata && typeof r.metadata.code === 'string');
}

export function registerRoutes(app: express.Application) {
  app.get('/api/rooms', async (_req, res) => {
    const out: RoomListing[] = (await listings()).map((r) => {
      const m = r.metadata as RoomListing;
      return {
        code: m.code,
        name: m.name,
        visibility: m.visibility,
        mode: m.mode,
        theme: m.theme,
        players: m.players,
        capacity: m.capacity,
        status: m.status,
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
    res.json({ roomId: room.roomId, visibility: m.visibility, status: m.status, players: m.players, capacity: m.capacity });
  });
}

/** Build (not start) the game server. No `.env` loading: configuration is `PORT` from the process env only. */
export function createServer() {
  return defineServer({
    rooms: { [ROOM_NAME]: defineRoom(MafiaRoom) },
    transport: new WebSocketTransport(),
    express: registerRoutes,
    greet: false,
  });
}
