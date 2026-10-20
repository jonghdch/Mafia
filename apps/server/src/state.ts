import { schema, t, type SchemaType } from '@colyseus/schema';

/** Public seat info only. Roles never live in synced state. */
export const SeatSchema = schema(
  {
    id: t.string(),
    nickname: t.string(),
    photo: t.string(),
    isAI: t.boolean(),
    connected: t.boolean(),
    /** 머더 미스터리: 이번 판 페르소나 이름·사진 (모두에게 공개, 빈 문자열이면 닉네임) */
    personaName: t.string(),
    personaPhoto: t.string(),
    /** AI 자리의 기본 이름. 방장이 페르소나를 입히면 nickname 만 바뀌고 이 값은 남는다 (사람은 빈 문자열) */
    aiName: t.string(),
  },
  'Seat',
);
export type SeatSchema = SchemaType<typeof SeatSchema>;

/** 관전자: 닉네임만. 사진·프로필 ID 는 두지 않는다 */
export const SpectatorSchema = schema(
  {
    id: t.string(),
    nickname: t.string(),
  },
  'Spectator',
);
export type SpectatorSchema = SchemaType<typeof SpectatorSchema>;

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
    /** 'mafia' | 'mystery' */
    kind: t.string(),
    /** 머더 미스터리: 이야기 id·제목, 대결 방식, 난이도 (공개 정보) */
    scenarioId: t.string(),
    story: t.string(),
    match: t.string(),
    difficulty: t.string(),
    /** 머더 미스터리 머피아 옵션 (사용자 2026-10-20) */
    murder: t.boolean(),
    theme: t.string(),
    capacity: t.number(),
    /** 시작할 수 있는 최소 인원 (마피아 5, 머더 미스터리 = 이야기 최소 인원) */
    minPlayers: t.number(),
    /** 정원으로 고를 수 있는 최대 (마피아 8, 머더 미스터리 = 이야기 최대 인원). 방 설정 수정 창이 쓴다 */
    maxPlayers: t.number(),
    /** 마피아 방 직업 구성: 방장이 정했으면 true 와 마피아·의사·경찰 수 (시민은 시작 인원에서 나머지). false 면 인원표 */
    customRoles: t.boolean(),
    roleMafia: t.number(),
    roleDoctor: t.number(),
    rolePolice: t.number(),
    /** 방 설정: 밤·낮 길이(초). 대기실에서만 바뀐다 */
    nightSec: t.number(),
    daySec: t.number(),
    code: t.string(),
    status: t.string(),
    hostId: t.string(),
    seats: t.array(SeatSchema),
    spectators: t.array(SpectatorSchema),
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
