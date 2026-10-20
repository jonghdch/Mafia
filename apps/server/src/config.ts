/**
 * Server tunables in one place. `timers` is mutable on purpose: tests shorten it
 * (`Object.assign(timers, fastTimers)`), nothing reachable from a client touches it.
 * Values are temporary until playtesting.
 */
export const timers = {
  /** role_reveal -> `timeout` */
  roleRevealMs: 30_000, // 직업 확인·페르소나 고르기 30초 (사용자 2026-10-21)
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
};

export const limits = {
  nicknameMin: 2,
  nicknameMax: 10,
  photoMaxBytes: 100 * 1024,
  /** 웹소켓 메시지 한 개의 최대 크기. 페르소나 사진(photoMaxBytes)이 들어가는 메시지가 있어 여유를 둔다 (기본 4KB 를 넘으면 연결이 끊긴다) */
  messageMaxBytes: 100 * 1024 + 16 * 1024,
  /** 페르소나 이름 (웹 LIMITS.charNameMax 와 같게) */
  personaNameMax: 12,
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
};

export const DEFAULT_THEME = 'fog-village';

/** Temporary AI name pool per theme (PRD: names come from the theme data). */
export const AI_NAMES: Record<string, string[]> = {
  'fog-village': ['안개', '이끼', '그림자', '등불', '까마귀', '솔잎', '여울', '달무리'],
};
export const AI_NAMES_FALLBACK = AI_NAMES['fog-village']!;
