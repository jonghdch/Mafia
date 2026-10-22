import type { MapLocation, MysterySetup, Scenario } from './scenario.js';
import type { PlayerSeat } from '../types.js';

// 머더 미스터리 한 판의 상태·행동·결과·보기 타입과 규칙 상수. game.ts 가 전부 그대로 내보낸다

export type MysteryPhase = 'reading' | 'opening' | 'investigate' | 'discuss' | 'accuse' | 'revote' | 'ended';
/** 팀전 = 다 같이 한 명 지목(중국식) / 개인전 = 각자 적어 냄(서양식) */
export type MysteryMatch = 'team' | 'solo';
/** 어려움 = 범인과 함께 결정적 증거·수법까지 맞혀야 한다(디셉션 규칙) */
export type MysteryDifficulty = 'normal' | 'hard';

/**
 * 단계별 길이(초). 한 판을 다 채우면 약 35분 (사용자 2026-10-20 "30분에서 40분으로 잡자").
 * 서버가 초 단위를 곱한다. 모두 준비하면 일찍 넘어간다
 */
export const MYSTERY_SECONDS: Readonly<Record<Exclude<MysteryPhase, 'ended'>, number>> = {
  reading: 240,
  opening: 240,
  /** 장소에서 대화하고 행동을 글로 써 2~3번 판정받는 시간 (사용자 2026-10-23 새 조사 방식, 90 → 150초) */
  investigate: 150,
  discuss: 360,
  accuse: 180,
  revote: 90,
};

/** 오프닝 자기소개는 한 사람당 두 줄. 모두 다 쓰면 바로 조사로 (사용자 2026-10-20) */
export const OPENING_LINES = 2;
/** 조사 한 라운드에 할 수 있는 행동 수 (사용자 2026-10-23 "난이도에 따라 2번에서 3번") */
export const SEARCH_TRIES: Readonly<Record<MysteryDifficulty, number>> = { normal: 3, hard: 2 };
/** 행동 글 길이 */
export const SEARCH_TEXT_MAX = 100;
/** 판정 묘사 길이 (서버가 자른다) */
export const NARRATION_MAX = 160;

export interface MysteryPlayer extends PlayerSeat {
  roleId: string;
  /** 머피아에서 살해되면 false */
  alive: boolean;
}

/** 머피아를 켜면 이 인원부터 (사용자 2026-10-20 "최소 인원 6명") */
export const MURDER_MIN_PLAYERS = 6;

export interface MysteryMessage {
  round: number;
  playerId: string;
  text: string;
  /** 조사 중 장소 대화: 그 라운드에 이 장소에 있던 사람만 본다 (사용자 2026-10-23). 없으면 모두 */
  locationId?: string;
}

/** 조사 행동 하나: 플레이어가 쓴 글과 판정 결과 */
export interface MysterySearch {
  round: number;
  playerId: string;
  locationId: string;
  text: string;
  /** 찾은 단서. 못 찾았으면 null */
  clueId: string | null;
  /** 장면 묘사 (AI). 단서 문장은 이야기 파일 원문 그대로 따로 보여 준다 */
  narration: string;
}

export interface MysteryVote {
  targetId: string;
  evidence?: string;
  method?: string;
}

export interface MysteryState {
  scenario: Scenario;
  match: MysteryMatch;
  difficulty: MysteryDifficulty;
  /** 머피아: 범인 쪽이 라운드마다 단서 숨기기 대신 살인을 고를 수 있다 */
  murder: boolean;
  setup: MysterySetup;
  phase: MysteryPhase;
  /** 0 = 조사 전(대본·오프닝), 1부터 라운드 */
  round: number;
  players: MysteryPlayer[];
  ready: string[];
  /** 이번 라운드 이동: playerId → locationId */
  moves: Record<string, string>;
  /** 이번 라운드에 행동(숨김·넘김·살인)을 정한 범인 쪽 */
  hideDecided: string[];
  /** 이번 라운드에 살인을 고른 범인 쪽 */
  killers: string[];
  /** 살해 기록 (누가 죽였는지는 남기지 않는다) */
  deaths: { round: number; playerId: string; locationId: string }[];
  /** 지난 라운드까지의 이동 기록 */
  visits: { round: number; playerId: string; locationId: string }[];
  /** 숨겨진 단서 → 숨긴 사람. 엔딩까지 아무도 못 찾는다 */
  hidden: Record<string, string>;
  /** 단서 → 가진 사람들 (찾은 순서) */
  holders: Record<string, string[]>;
  /** 단서를 찾은 라운드·장소 (가진 사람별) */
  finds: { clueId: string; playerId: string; round: number; locationId: string }[];
  /** 조사 행동 기록 (판정이 끝난 것) */
  searches: MysterySearch[];
  /** 지금 판정을 기다리는 행동: playerId → 글 */
  pending: Record<string, string>;
  /** 공개된 단서 → 공개한 사람 */
  revealed: { clueId: string; by: string }[];
  /**
   * 마지막 라운드 전에 범인 쪽이 아닌 사람이 범인을 가리키는 단서를 찾으면 찾은 사람만 알린다(내용은 숨김)
   * (사용자 2026-10-20 "2번으로 하고")
   */
  alerts: { round: number; playerIds: string[] }[];
  messages: MysteryMessage[];
  votes: Record<string, MysteryVote>;
  /** 재투표 후보. 첫 지목이면 null */
  candidates: string[] | null;
  result: MysteryResult | null;
}

export interface MysteryScore {
  id: string;
  points: number;
  rank: number;
  exp: number;
  correct: boolean;
  hardCorrect: boolean;
  /** 이룬 개인 목표 id */
  goals: string[];
  escaped: boolean;
  chat: number;
}

export interface MysteryResult {
  culpritId: string;
  accompliceId: string | null;
  /** 팀전: 최종 지목된 사람(동률·무표면 null) / 개인전: 단독 최다 지목자(없으면 null) */
  accused: string | null;
  /** 범인이 잡혔나 (팀전: 지목됨, 개인전: 단독 최다 지목) */
  caught: boolean;
  winners: string[];
  scores: MysteryScore[];
}

export type MysteryAction =
  | { type: 'ready'; playerId: string }
  | { type: 'unready'; playerId: string }
  /** 서버만: 단계 시간이 다 됐다 */
  | { type: 'timeout' }
  | { type: 'speak'; playerId: string; text: string }
  | { type: 'move'; playerId: string; locationId: string }
  /** 이동한 뒤: 이 장소에서 할 행동을 글로 (사용자 2026-10-23). 판정은 서버가 searchResult 로 넣는다 */
  | { type: 'search'; playerId: string; text: string }
  /** 서버만: 판정 결과. failed = 판정하지 못함(횟수를 쓰지 않는다) */
  | { type: 'searchResult'; playerId: string; clueId: string | null; narration: string; failed?: boolean }
  /** 범인 쪽만, 이동한 뒤. null = 숨기지 않음 */
  | { type: 'hide'; playerId: string; clueId: string | null }
  /** 머피아, 범인 쪽만, 이동한 뒤: 이번 라운드 살인 (그 장소에 단둘이면 성공) */
  | { type: 'kill'; playerId: string }
  | { type: 'reveal'; playerId: string; clueId: string }
  | { type: 'accuse'; playerId: string; targetId: string; evidence?: string; method?: string };

export type MysteryActionType = MysteryAction['type'];

export type MysteryError =
  | 'wrong_phase'
  | 'unknown_player'
  | 'invalid_target'
  | 'invalid_text'
  | 'already_moved'
  | 'not_moved'
  | 'already_decided'
  | 'wrong_role'
  | 'invalid_answer'
  | 'wrong_mode'
  | 'dead_actor'
  | 'chat_limit'
  | 'no_tries'
  | 'busy';

export type MysteryActionResult = { ok: true; state: MysteryState } | { ok: false; error: MysteryError };

export interface MysteryConfig {
  scenario: Scenario;
  players: PlayerSeat[];
  seed: number;
  match: MysteryMatch;
  difficulty: MysteryDifficulty;
  /** 머피아 (기본 끔) */
  murder?: boolean;
}

export interface MysteryClueView {
  id: string;
  text: string;
  /** 내가 찾은 라운드·장소 */
  round: number;
  locationId: string;
  revealed: boolean;
}

export interface MysteryView {
  /** 관전자·공개 보기는 null */
  viewerId: string | null;
  story: { id: string; title: string; intro: string; rounds: number; map: { image?: string; locations: MapLocation[] }; lineup?: string };
  match: MysteryMatch;
  difficulty: MysteryDifficulty;
  /** 머피아 켜짐 */
  murder: boolean;
  phase: MysteryPhase;
  round: number;
  /** 배역 이름·기본 설정은 모두에게 공개 */
  players: { id: string; name: string; isAI: boolean; alive: boolean; role: { id: string; name: string; profile: string } }[];
  /** 머피아: 누가 어디서 쓰러졌나 (누가 죽였는지는 없다) */
  deaths: { round: number; playerId: string; locationId: string }[];
  you: {
    roleId: string;
    keywords: string[];
    secret: string;
    goals: { id: string; text: string; done: boolean }[];
    /** 연기 도우미: 예시 대사·물어볼 것 */
    talk: string[];
    ask: string[];
    culprit: boolean;
    accomplice: boolean;
    /** 범인 쪽만: 이번 사건 */
    case?: { motive: string; weapon: string; method: string; timeline: string[]; cover: string[] };
    move: string | null;
    /** 범인 쪽만, 이동한 뒤: 숨길 수 있는 단서 */
    hideOptions: { id: string; text: string }[];
    hideDecided: boolean;
    /** 머피아, 범인 쪽, 이동한 뒤 아직 정하지 않았을 때: 살인을 고를 수 있다 */
    canKill: boolean;
    /** 이번 라운드에 살인을 골랐다 */
    killing: boolean;
    /** 오프닝에서 더 쓸 수 있는 소개 줄 수 (오프닝이 아니면 0) */
    introLeft: number;
    /** 내가 숨긴 단서 */
    hid: { id: string; text: string }[];
    clues: MysteryClueView[];
    /** 라운드마다 내가 간 곳과 거기서 본 사람 */
    seen: { round: number; locationId: string; with: string[] }[];
    /** 조사 중: 지금 나와 같은 장소에 있는 사람 (바로 보인다, 사용자 2026-10-23) */
    here: string[];
    /** 조사 중: 이번 라운드에 남은 행동 수 */
    triesLeft: number;
    /** 판정을 기다리는 내 행동 글. 없으면 null */
    searching: string | null;
    /** 내 행동과 판정 결과 (모든 라운드). 찾은 단서는 원문 그대로 */
    searches: { round: number; locationId: string; text: string; narration: string; clue: { id: string; text: string } | null }[];
    vote: MysteryVote | null;
  } | null;
  ready: string[];
  /** 이번 라운드에 이동을 마친 사람 (어디로 갔는지는 안 보인다) */
  moved: string[];
  voted: string[];
  revealed: { id: string; text: string; by: string }[];
  /** 결정적 단서를 찾은 사람 알림 (라운드별, 내용 없음) */
  alerts: { round: number; playerIds: string[] }[];
  messages: MysteryMessage[];
  accuse: { candidates: string[] | null; options: { evidence: string[]; method: string[] } | null };
  /** 끝난 뒤에만: 진실 전부 */
  result: (MysteryResult & {
    culpritRoleId: string;
    motive: string;
    weapon: string;
    method: string;
    timeline: string[];
    ending: string;
    hard: { evidence: string; method: string } | null;
    clues: { id: string; text: string; locationId: string | null; holders: string[]; hidden: boolean; pointsTo: string | null }[];
    roles: { playerId: string; roleId: string; secret: string }[];
    votes: Record<string, MysteryVote>;
  }) | null;
}
