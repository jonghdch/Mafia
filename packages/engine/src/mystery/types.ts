import type { MapLocation, MysterySetup, Scenario } from './scenario.js';
import type { PlayerSeat } from '../types.js';

// 머더 미스터리 한 판의 상태·행동·결과·보기 타입과 규칙 상수. game.ts 가 전부 그대로 내보낸다

export type MysteryPhase = 'reading' | 'opening' | 'investigate' | 'discuss' | 'accuse' | 'ended';

/**
 * 단계별 길이(초). 서버가 초 단위를 곱한다. 모두 누르면 일찍 넘어간다
 * (사용자 2026-11-19 "조사 시간은 8분, 토론 시간은 10분 … 원하면 다음으로 넘길 수 있게")
 */
export const MYSTERY_SECONDS: Readonly<Record<Exclude<MysteryPhase, 'ended'>, number>> = {
  reading: 240,
  opening: 240,
  investigate: 480,
  discuss: 600,
  accuse: 180,
};

/** 오프닝 자기소개는 한 사람당 두 줄. 모두 다 쓰면 바로 조사로 (사용자 2026-10-20) */
export const OPENING_LINES = 2;
/** 기본 라운드 수. 마지막 토론에서 방장이 [다음 라운드]를 누르면 한 라운드 더 (사용자 2026-11-19) */
export const MYSTERY_ROUNDS = 2;
/** [다음 라운드]로 늘릴 수 있는 최대 라운드 수 */
export const MYSTERY_MAX_ROUNDS = 3;
/** 행동 글 길이 */
export const SEARCH_TEXT_MAX = 100;
/** 판정 묘사 길이 (서버가 자른다) */
export const NARRATION_MAX = 160;

export interface MysteryPlayer extends PlayerSeat {
  roleId: string;
}

export interface MysteryMessage {
  round: number;
  playerId: string;
  text: string;
  /** 조사 중 장소 대화: 말한 장소 (사용자 2026-10-23). 없으면 모두에게 */
  locationId?: string;
  /** 장소 대화를 받은 사람 = 말할 때 그 장소에 있던 사람 (말한 사람 포함). 떠난 사람·나중에 온 사람은 못 본다 */
  to?: string[];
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
}

/** 지목 답: 범인 쪽이 아닌 사람이 범인과 함께 글로 낸다 (사용자 2026-11-17). 정답 = 이번 사건의 motive·weapon·method */
export interface MysteryAnswer {
  motive: string;
  means: string;
  method: string;
}
/** 채점 결과: 항목마다 뜻이 맞았나 */
export type MysteryMarks = Record<keyof MysteryAnswer, boolean>;
/** 지목 답 한 칸 길이 */
export const ANSWER_TEXT_MAX = 100;

export interface MysteryState {
  scenario: Scenario;
  setup: MysterySetup;
  phase: MysteryPhase;
  /** 0 = 조사 전(대본·오프닝), 1부터 라운드 */
  round: number;
  /** 이번 판의 라운드 수. MYSTERY_ROUNDS 에서 시작해 [다음 라운드]마다 1씩 (최대 MYSTERY_MAX_ROUNDS) */
  rounds: number;
  players: MysteryPlayer[];
  ready: string[];
  /** 지금 있는 장소: playerId → locationId. 조사 중에는 자유롭게 옮긴다 (사용자 2026-11-19) */
  moves: Record<string, string>;
  /** 이동 기록 (옮길 때마다 한 줄) */
  visits: { round: number; playerId: string; locationId: string }[];
  /** 단서 → 가진 사람. 단서는 하나뿐이라 한 명 (사용자 2026-11-24) */
  holder: Record<string, string>;
  /** 단서를 찾은 라운드·장소 (가진 사람별) */
  finds: { clueId: string; playerId: string; round: number; locationId: string }[];
  /** 조사 행동 기록 (판정이 끝난 것) */
  searches: MysterySearch[];
  /** 지금 판정을 기다리는 행동: playerId → 글 */
  pending: Record<string, string>;
  /** 공개된 단서 → 공개한 사람 */
  revealed: { clueId: string; by: string }[];
  /** 토론 탁자에 놓인 자료와 자리. 뒤에 있을수록 위에 놓인다 (사용자 2026-11-24 "끌어서 자유 배치") */
  table: MysteryTablePiece[];
  /** 조사 중 찍은 사진. 한 장뿐이고 찍은 사람만 갖는다(복제 없음) (사용자 2026-11-24) */
  photos: MysteryPhoto[];
  messages: MysteryMessage[];
  votes: Record<string, MysteryVote>;
  /** 첫 지목 때 낸 답 (범인 쪽은 없음) */
  answers: Record<string, MysteryAnswer>;
  /** 끝난 뒤 채점 결과. 채점 전엔 null */
  marks: Record<string, MysteryMarks> | null;
  result: MysteryResult | null;
}

export interface MysteryScore {
  id: string;
  points: number;
  rank: number;
  exp: number;
  correct: boolean;
  /** 맞혀서 점수에 든 지목 답 수 (범인을 맞혔을 때만, 0~3) */
  answers: number;
  /** 이룬 개인 목표 id */
  goals: string[];
  escaped: boolean;
  chat: number;
}

export interface MysteryResult {
  culpritId: string;
  accompliceId: string | null;
  /** 가장 많이 지목된 사람 (동률·무표면 null) */
  accused: string | null;
  /** 범인이 가장 많이 지목됐나 */
  caught: boolean;
  winners: string[];
  scores: MysteryScore[];
  /** 지목 답 채점이 끝났나. 끝나기 전 점수에는 지목 답 점수가 없다 */
  graded: boolean;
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
  /** 봉투에서 탁자로 끌어다 놓기 = 공개 (사용자 2026-11-24). x·y = 탁자 위 자리(%). 없으면 엔진이 빈 쪽에 놓는다 */
  | { type: 'reveal'; playerId: string; clueId: string; x?: number; y?: number }
  /** 조사 중 지금 있는 방에서 사진 찍기. frame = 방 그림 위 찍을 영역(%) */
  | { type: 'photo'; playerId: string; frame: MysteryFrame }
  /** 탁자에 놓인 자료를 옮긴다 (누구나, 모두 같은 탁자를 본다) */
  | { type: 'place'; playerId: string; itemId: string; x: number; y: number }
  /** 범인 쪽이 아니면 answer 가 있어야 한다 */
  | { type: 'accuse'; playerId: string; targetId: string; answer?: MysteryAnswer }
  /** 마지막 토론에서 방장만 (방장인지는 서버가 본다): 한 라운드 더 */
  | { type: 'addRound'; playerId: string }
  /** 마지막 토론에서 방장만: [결론 내리기] → 범인 지목 */
  | { type: 'conclude'; playerId: string }
  /** 서버만, 끝난 뒤 한 번: 지목 답 채점 결과 */
  | { type: 'grade'; marks: Record<string, MysteryMarks> };

export type MysteryActionType = MysteryAction['type'];

export type MysteryError =
  | 'wrong_phase'
  | 'unknown_player'
  | 'invalid_target'
  | 'invalid_text'
  | 'not_moved'
  | 'not_last_round'
  | 'max_rounds'
  | 'invalid_answer'
  | 'wrong_mode'
  | 'chat_limit'
  | 'busy';

export type MysteryActionResult = { ok: true; state: MysteryState } | { ok: false; error: MysteryError };

export interface MysteryConfig {
  scenario: Scenario;
  players: PlayerSeat[];
  seed: number;
  /** 배역 고르기에서 정한 배역 playerId → roleId (casting.ts). 없으면 시스템이 무작위로 나눈다 */
  assignment?: Record<string, string>;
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
  phase: MysteryPhase;
  round: number;
  /** 배역 이름·기본 설정은 모두에게 공개 */
  players: { id: string; name: string; isAI: boolean; role: { id: string; name: string; profile: string } }[];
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
    /** 오프닝에서 더 쓸 수 있는 소개 줄 수 (오프닝이 아니면 0) */
    introLeft: number;
    clues: MysteryClueView[];
    /** 라운드마다 내가 간 곳과 거기서 본 사람 */
    seen: { round: number; locationId: string; with: string[] }[];
    /** 조사 중: 지금 나와 같은 장소에 있는 사람 (바로 보인다, 사용자 2026-10-23) */
    here: string[];
    /** 판정을 기다리는 내 행동 글. 없으면 null */
    searching: string | null;
    /** 내 행동과 판정 결과 (모든 라운드). 찾은 단서는 원문 그대로 */
    searches: { round: number; locationId: string; text: string; narration: string; clue: { id: string; text: string } | null }[];
    vote: MysteryVote | null;
    /** 내가 찍은 사진 (탁자에 놓은 것 포함) */
    photos: MysteryPhotoView[];
    /** 내가 낸 지목 답과 (끝나고 채점됐으면) 맞음·틀림 */
    answer: (MysteryAnswer & { marks: MysteryMarks | null }) | null;
  } | null;
  ready: string[];
  /** 이번 라운드에 장소에 간 사람 (어디로 갔는지는 안 보인다) */
  moved: string[];
  /** 마지막 라운드 토론인가: 방장이 [다음 라운드]·[결론 내리기]를 고른다 */
  lastRound: boolean;
  /** 지금 [다음 라운드]로 한 라운드 더 할 수 있나 */
  canAddRound: boolean;
  voted: string[];
  revealed: { id: string; text: string; by: string }[];
  /** 토론 탁자: 공개된 자료와 자리 (모두에게 같다) */
  table: MysteryTableView[];
  messages: MysteryMessage[];
  /** 끝난 뒤에만: 진실 전부 */
  result: (MysteryResult & {
    culpritRoleId: string;
    motive: string;
    weapon: string;
    method: string;
    timeline: string[];
    ending: string;
    clues: { id: string; text: string; locationId: string | null; holder: string | null; pointsTo: string | null }[];
    roles: { playerId: string; roleId: string; secret: string }[];
    votes: Record<string, MysteryVote>;
  }) | null;
}

/** 탁자 위 자료 하나: 단서 id (사진은 사진 id). x·y = 탁자 위 가운데 자리(%, 0~100) */
export interface MysteryTablePiece {
  id: string;
  by: string;
  x: number;
  y: number;
}

/** 탁자 위 자료 보기. 단서면 원문, 사진이면 찍은 영역. 둘 다 찾은(찍은) 라운드·장소 */
export type MysteryTableView = MysteryTablePiece &
  ({ kind: 'clue'; text: string; round: number; locationId: string } | { kind: 'photo'; round: number; locationId: string; frame: MysteryFrame });

/** 방 그림 위 영역(%, 0~100). 사진이 찍은 곳 */
export interface MysteryFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 사진 한 장 (사용자 2026-11-24 "단서나 찍은 사진은 무조건 1개여야하고 복제되지 않아야해") */
export interface MysteryPhoto {
  id: string;
  playerId: string;
  round: number;
  locationId: string;
  frame: MysteryFrame;
}

export interface MysteryPhotoView {
  id: string;
  round: number;
  locationId: string;
  frame: MysteryFrame;
  revealed: boolean;
}
