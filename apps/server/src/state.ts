import { schema, t, type SchemaType } from '@colyseus/schema';

/** Public seat info only. Roles never live in synced state. */
export const SeatSchema = schema(
  {
    id: t.string(),
    nickname: t.string(),
    photo: t.string(),
    isAI: t.boolean(),
    connected: t.boolean(),
  },
  'Seat',
);
export type SeatSchema = SchemaType<typeof SeatSchema>;

export const ChatLineSchema = schema(
  {
    seatId: t.string(),
    nickname: t.string(),
    text: t.string(),
    at: t.number(),
  },
  'ChatLine',
);
export type ChatLineSchema = SchemaType<typeof ChatLineSchema>;

export const MafiaState = schema(
  {
    // settings (never the password)
    name: t.string(),
    visibility: t.string(),
    mode: t.string(),
    theme: t.string(),
    capacity: t.number(),
    code: t.string(),
    status: t.string(),
    hostId: t.string(),
    seats: t.array(SeatSchema),
    chat: t.array(ChatLineSchema),
    // game progress only; per-player data goes through `client.send('view')`
    phase: t.string(),
    day: t.number(),
    deadline: t.number(),
    /** server clock when `deadline` was set (and refreshed on join/reconnect); clients derive their offset from it */
    serverNow: t.number(),
    gameResult: t.string(),
  },
  'MafiaState',
);
export type MafiaState = SchemaType<typeof MafiaState>;
