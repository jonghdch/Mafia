export type Role = 'mafia' | 'doctor' | 'police' | 'citizen';
export type Team = 'mafia' | 'citizens';
export type Phase =
  | 'role_reveal'
  | 'night'
  | 'morning'
  /** 클래식 낮의 첫 단계: 자유 채팅 */
  | 'free_talk'
  /** 자유 채팅 (클래식은 의심 표시도 가능) */
  | 'discussion'
  /** 베이직: 처형 투표 / 클래식: 지목 투표 */
  | 'vote'
  /** 클래식: 지목된 사람만 말한다 */
  | 'last_words'
  /** 클래식: 지목된 사람을 뺀 생존자의 찬반 투표 */
  | 'final_vote'
  | 'ended';
export type GameMode = 'classic' | 'basic';
export type GameResult = 'mafia' | 'citizens' | 'draw';

export interface PlayerSeat {
  id: string;
  name: string;
  isAI: boolean;
}

export interface GameConfig {
  players: PlayerSeat[];
  seed: number;
  /** default 'classic' */
  mode?: GameMode;
  /** default 10 */
  maxDays?: number;
  /** 방장이 정한 마피아·의사·경찰 수. 시민은 실제 인원에서 나머지. 없으면 인원표 (사용자 2026-10-21) */
  roles?: SpecialRoles;
}

/** 직업 구성에서 방장이 정하는 몫 */
export interface SpecialRoles {
  mafia: number;
  doctor: number;
  police: number;
}

export interface PlayerState extends PlayerSeat {
  role: Role;
  alive: boolean;
  /** 죽은 이유. 처형된 직업은 베이직에서만 바로 공개한다 */
  death: 'killed' | 'executed' | null;
  /** 사망·처형된 일차. 생존 중이면 null */
  deathDay: number | null;
}

export interface ChatMessage {
  day: number;
  playerId: string;
  text: string;
}

export interface NightResult {
  killed: string | null;
  /** true if the doctor blocked the kill. Stored, but not exposed publicly. */
  saved: boolean;
}

export interface VoteResult {
  /** 베이직은 최다 득표자가 바로 처형된다. 클래식은 여기서 항상 null (찬반 투표 뒤에 결정) */
  executed: string | null;
  /** 최다 득표자. 동점이거나 표가 없으면 null */
  nominee: string | null;
  tally: Record<string, number>;
}

/** 클래식 찬반 투표 결과 */
export interface FinalVoteResult {
  nominee: string;
  approve: number;
  reject: number;
  executed: string | null;
}

export interface Investigation {
  day: number;
  targetId: string;
  isMafia: boolean;
}

/** 마피아·의사가 실제로 확정한 개인 밤 행동 기록 */
export interface NightActionRecord {
  day: number;
  actorId: string;
  type: 'attack' | 'protect';
  targetId: string;
}

export interface NightActions {
  /** mafiaId -> targetId */
  mafiaPicks: Record<string, string>;
  doctorTarget: string | null;
  policeTarget: string | null;
}

/**
 * Extension point for future per-turn effects (e.g. blackout, silence, buffs).
 * Intentionally empty: no effect exists yet and the engine never reads this list.
 */
export type TurnEffect = never;

export interface GameState {
  mode: GameMode;
  maxDays: number;
  seed: number;
  /** PRNG state (mulberry32) */
  rng: number;
  phase: Phase;
  day: number;
  players: PlayerState[];
  ready: string[];
  night: NightActions;
  investigations: Investigation[];
  nightActionHistory: NightActionRecord[];
  lastNightResult: NightResult | null;
  messages: ChatMessage[];
  /** 의심 표시 (클래식 토론, 표가 아님): markerId -> targetId. 매일 비운다 */
  suspicion: Record<string, string>;
  /** voterId -> targetId | null (abstain) */
  votes: Record<string, string | null>;
  /** 클래식: 지목된 사람 (last_words, final_vote 동안) */
  nominee: string | null;
  /** voterId -> approve (안 누르면 키 없음 = 기권) */
  finalVotes: Record<string, boolean>;
  lastVoteResult: VoteResult | null;
  lastFinalVote: FinalVoteResult | null;
  result: GameResult | null;
  effects: TurnEffect[];
}

export type Action =
  | { type: 'ready'; playerId: string }
  /** take a ready back while role_reveal is still waiting for others */
  | { type: 'unready'; playerId: string }
  | { type: 'timeout' }
  | { type: 'mafiaTarget'; actorId: string; targetId: string }
  | { type: 'doctorProtect'; actorId: string; targetId: string }
  | { type: 'policeInvestigate'; actorId: string; targetId: string }
  | { type: 'resolveNight' }
  /** morning -> 낮 (클래식 free_talk, 베이직 discussion) */
  | { type: 'startDay' }
  /** free_talk / discussion / last_words 시간 종료 -> 다음 단계 */
  | { type: 'endChat' }
  | { type: 'speak'; playerId: string; text: string }
  /** 클래식 토론에서만. targetId null = 표시 지우기 */
  | { type: 'suspect'; playerId: string; targetId: string | null }
  | { type: 'castVote'; voterId: string; targetId: string | null }
  | { type: 'resolveVote' }
  | { type: 'finalVote'; voterId: string; approve: boolean }
  | { type: 'resolveFinalVote' };

export type ActionType = Action['type'];

export type ActionError =
  | 'wrong_phase'
  | 'unknown_player'
  | 'dead_actor'
  | 'wrong_role'
  | 'invalid_target'
  | 'not_nominee'
  | 'is_nominee'
  | 'invalid_text';

export type ActionResult = { ok: true; state: GameState } | { ok: false; error: ActionError };

export type ConfigErrorCode = 'invalid_player_count' | 'duplicate_player_id' | 'invalid_config' | 'invalid_roles';

export class ConfigError extends Error {
  readonly code: ConfigErrorCode;
  constructor(code: ConfigErrorCode, message: string) {
    super(message);
    this.name = 'ConfigError';
    this.code = code;
  }
}

export interface PublicPlayer {
  id: string;
  name: string;
  isAI: boolean;
  alive: boolean;
  /** 공개 사망 일차. 이전 클라이언트 fixture와의 호환을 위해 optional */
  deathDay?: number | null;
  /** 공개 사망 원인. 직업 공개 여부와 무관하다 */
  death?: 'killed' | 'executed' | null;
  /** present once the game has ended, or right after a basic-mode execution */
  role?: Role;
}

export interface PlayerView {
  /** null for the public (moderator) view */
  viewerId: string | null;
  you: {
    role: Role;
    /** other mafia members' ids (mafia only) */
    teammates?: string[];
    /** own investigation results (police only) */
    investigations?: Investigation[];
    /** own resolved mafia/doctor choices only */
    nightActions?: Array<Omit<NightActionRecord, 'actorId'>>;
  } | null;
  players: PublicPlayer[];
  mode: GameMode;
  /** 이 판의 공개 직업 구성. 누가 무슨 직업인지는 포함하지 않는다. */
  roleCounts?: Record<Role, number>;
  phase: Phase;
  day: number;
  messages: ChatMessage[];
  /** 클래식 토론 중 의심 표시 집계 (targetId -> count). 토론 밖에서는 {} */
  suspicion: Record<string, number>;
  /** 내 의심 표시 */
  mySuspect: string | null;
  /** 지목된 사람 (last_words, final_vote 동안) */
  nominee: string | null;
  lastNightResult: { killed: string | null } | null;
  lastVoteResult: VoteResult | null;
  lastFinalVote: FinalVoteResult | null;
  result: GameResult | null;
}
