/**
 * Server tunables in one place. `timers` is mutable on purpose: tests shorten it
 * (`Object.assign(timers, fastTimers)`), nothing reachable from a client touches it.
 * Values are temporary until playtesting.
 */
export const timers = {
  /** role_reveal -> `timeout` */
  roleRevealMs: 45_000,
  /** night -> `resolveNight` (earlier when every night actor has acted) */
  nightMs: 30_000,
  /** morning -> `startDiscussion` */
  morningMs: 6_000,
  /** one discussion turn -> `skipTurn` */
  discussionTurnMs: 30_000,
  /** vote -> `resolveVote` (earlier when every alive seat has voted) */
  voteMs: 30_000,
  /** how long a dropped human keeps the seat during a game */
  reconnectSeconds: 60,
  /** how long a dropped human keeps the seat in the lobby */
  lobbyReconnectSeconds: 20,
  /** AI: delay before a night action / vote / ready */
  aiActMs: 500,
  /** AI: delay before its speaking turn line */
  aiSpeakMs: 1_000,
};

export const limits = {
  nicknameMin: 2,
  nicknameMax: 10,
  photoMaxBytes: 100 * 1024,
  chatMin: 1,
  chatMax: 200,
  lobbyChatKeep: 100,
  /** stored history per private channel (mafia, dead) */
  privateChatKeep: 100,
  chatIntervalMs: 1_000,
  capacityMin: 5,
  capacityMax: 8,
};

export const DEFAULT_THEME = 'fog-village';

/** Temporary AI name pool per theme (PRD: names come from the theme data). */
export const AI_NAMES: Record<string, string[]> = {
  'fog-village': ['안개', '이끼', '그림자', '등불', '까마귀', '솔잎', '여울', '달무리'],
};
export const AI_NAMES_FALLBACK = AI_NAMES['fog-village']!;
