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
    /** AI 자리의 기본 사진. 페르소나를 벗기면 이 값으로 돌아간다 (없거나 사람이면 빈 문자열) */
    aiPhoto: t.string(),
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
    /** 머더 미스터리: 이야기 id·제목 (공개 정보) */
    scenarioId: t.string(),
    story: t.string(),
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
    /** 머더 미스터리: 사람이 나가 판이 멈춰 있다 (사용자 2026-12-08). 돌아오면 남은 시간부터 이어 간다 */
    paused: t.boolean(),
    /** 저장한 판을 불러온 방이면 그 저장 번호. 원래 멤버가 모여 [재개]하면 0 (사용자 2026-12-08) */
    resumeId: t.number(),
    /** 머더 미스터리 대화 방식: 'voice' 음성 | 'voiceChat' 음성 채팅 | 'text' 일반 채팅 (사용자 2026-11-24). 마피아 방은 'text' */
    talkMode: t.string(),
    /** 이 방에 AI 자리를 넣을 수 있나. 마피아는 늘, 머더 미스터리는 테스트 이야기에서만 (사용자 2026-12-08 "ai 플레이어로 안 넣기로 했잖아") */
    aiAllowed: t.boolean(),
  },
  'MafiaState',
);
export type MafiaState = SchemaType<typeof MafiaState>;
