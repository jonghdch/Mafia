/**
 * Server tunables in one place. `timers` is mutable on purpose: tests shorten it
 * (`Object.assign(timers, fastTimers)`), nothing reachable from a client touches it.
 * Values are temporary until playtesting.
 */
export const timers = {
  /** role_reveal -> `timeout` */
  roleRevealMs: 30_000, // 직업 확인·페르소나 고르기 30초 (사용자 2026-10-21)
  /** 직업 확인(대본 읽기)이 끝난 뒤 첫 밤(오프닝) 전 참가자 소개 (사용자 2026-10-23 "30초간" → 20초). 0 이면 건너뜀 */
  lineupMs: 20_000, // 30초 → 20초 (사용자 2026-10-23 "참가자 목록 화면 대기 시간 20초로 해")
  /** 머더 미스터리 배역 고르기(대본 읽기 전). 시간이 다 되면 안 고른 사람은 남은 배역에 무작위 (Claude 판단 2분, 2026-11-24) */
  castingMs: 120_000,
  /** morning -> `startDay` */
  morningMs: 6_000,
  /** vote -> `resolveVote` (earlier when every alive seat has voted). 고정 */
  voteMs: 30_000,
  /** last_words -> `endChat`. 고정, 일찍 끝나지 않는다 */
  lastWordsMs: 60_000,
  /** final_vote -> `resolveFinalVote` (earlier when every eligible seat has voted). 고정 */
  finalVoteMs: 20_000,
  /**
   * 방 설정(밤·낮 길이)의 1초가 실제로 몇 ms 인지. 밤과 대화 단계(자유발언·토론) 길이에만 곱한다.
   * 테스트가 줄여 쓴다. 고정 단계는 위 값을 그대로 쓴다.
   */
  secondMs: 1_000,
  /** how long a dropped human keeps the seat during a game */
  reconnectSeconds: 60,
  /** how long a dropped human keeps the seat in the lobby */
  lobbyReconnectSeconds: 20,
  /** AI: delay before a night action / vote / ready */
  aiActMs: 500,
  /** AI: delay before a chat line / suspicion mark */
  aiSpeakMs: 1_000,
  /** AI: 대화 단계에서 말·표시 시점을 흩뿌리는 최대 폭 (단계 길이의 60% 이내) */
  aiSpeakJitterMs: 15_000,
  /** AI: 새 공개 발언을 보고 반응하기까지 — 성향이 없는 봇의 기본값 (LLM 봇은 성향의 readMs) */
  aiReactMs: 4_000,
  /** AI: 반응 시점을 흩뿌리는 폭 (기본값) */
  aiReactJitterMs: 5_000,
  /** AI: 한 AI 가 연달아 말할 때 최소 간격 */
  aiLineGapMs: 10_000,
  /** AI: 새 말이 없어도 자유 대화를 스스로 다시 보는 간격 */
  aiPulseMinMs: 18_000,
  aiPulseMaxMs: 35_000,
};

export const limits = {
  nicknameMin: 2,
  nicknameMax: 10,
  photoMaxBytes: 100 * 1024,
  /** 웹소켓 메시지 한 개의 최대 크기. 페르소나 사진(photoMaxBytes)이 들어가는 메시지가 있어 여유를 둔다 (기본 4KB 를 넘으면 연결이 끊긴다) */
  messageMaxBytes: 100 * 1024 + 16 * 1024,
  /** 페르소나 이름 (웹 LIMITS.charNameMax 와 같게) */
  personaNameMax: 12,
  /** 클론의 LLM 프롬프트에 넣는 페르소나 설명 (웹 LIMITS 와 같게) */
  personaIntroMax: 40,
  personaPersonalityMax: 200,
  chatMin: 1,
  chatMax: 200,
  lobbyChatKeep: 100,
  /** stored history per private channel (mafia, dead) */
  privateChatKeep: 100,
  chatIntervalMs: 1_000,
  capacityMin: 5,
  capacityMax: 8,
  /** 한 방의 관전자 수 (사용자 2026-10-20) */
  spectatorMax: 2, // 관전 자리 2개 고정 (사용자 2026-10-21)
  /** 성향이 없는 대화형 봇의 기본값: 단계당 최대 줄 수, 이름이 안 나온 말에 반응할 확률 (사람 말 / AI 말). LLM 봇은 성향(TEMPERAMENTS)을 쓴다 */
  aiLinesPerStep: 3,
  aiReactChance: 0.3,
  aiReactChanceToAi: 0.12,
  /** 한 판에서 AI 전체가 OpenAI 를 부르는 최대 횟수 */
  aiCallsPerGame: 600,
  /** 방장이 1분에 보낼 수 있는 코드 초대 수 (사용자 2026-10-28 코드 추가, 횟수는 Claude 판단) */
  invitesPerMinute: 10,
  /** 초대 알림이 떠 있는 시간 (Claude 판단) */
  inviteTtlMs: 60_000,
};

export const DEFAULT_THEME = 'fog-village';

/** Temporary AI name pool per theme (PRD: names come from the theme data). */
export const AI_NAMES: Record<string, string[]> = {
  'fog-village': ['안개', '이끼', '그림자', '등불', '까마귀', '솔잎', '여울', '달무리'],
};
export const AI_NAMES_FALLBACK = AI_NAMES['fog-village']!;

/** AI 캐릭터 기본 사진: 이름 → 웹 정적 파일 주소 (사용자 2026-11-04). 파일은 apps/web/public/ai/ 에 있고 저장소에는 올리지 않는다(.gitignore). */
export const AI_PHOTOS: Record<string, string> = {
  여울: '/ai/yeoul.jpg',
  달무리: '/ai/dalmuri.jpg',
  까마귀: '/ai/kkamagwi.jpg',
};
