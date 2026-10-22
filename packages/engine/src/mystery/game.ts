import { cluesFor, setupMystery, type MapLocation, type MysterySetup, type Scenario } from './scenario.js';
import type { PlayerSeat } from '../types.js';

/**
 * 머더 미스터리 한 판의 진행. 순수 함수만 — 시간·봇은 서버가 맡는다.
 * 규칙 = docs/features/murder-mystery/design.md "이미 정한 것", 구현 명세 = spec.md 4절.
 */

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

/** 보상 점수(임시, 사용자 2026-10-20 "플레이해보면서") */
export const MYSTERY_POINTS = { correct: 3, hard: 2, goal: 2, escaped: 3 } as const;
/** 등수별 EXP: 1등·2등·3등, 그 밖 */
export const MYSTERY_EXP_BY_RANK = [120, 100, 80] as const;
export const MYSTERY_EXP_REST = 60;
const CHAT_EXP_PER_LINE = 2;
const CHAT_EXP_CAP = 30;
const MAX_TEXT = 500;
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

/** 모든 사건에 증거·수법 보기가 있어야 어려움을 고를 수 있다 */
export function supportsHard(s: Scenario): boolean {
  return s.culprits.every((c) => !!c.hard);
}

export function createMystery(config: MysteryConfig): MysteryState {
  const { scenario, players } = config;
  if (config.difficulty === 'hard' && !supportsHard(scenario)) throw new Error('hard: every case needs evidence·method choices');
  const ids = players.map((p) => p.id);
  if (new Set(ids).size !== ids.length) throw new Error('duplicate player id');
  if (config.murder && ids.length < MURDER_MIN_PLAYERS) throw new Error(`murder: at least ${MURDER_MIN_PLAYERS} players`);
  const setup = setupMystery(scenario, ids, config.seed); // 인원·형식이 안 맞으면 여기서 던진다
  return {
    scenario,
    match: config.match,
    difficulty: config.difficulty,
    murder: !!config.murder,
    setup,
    phase: 'reading',
    round: 0,
    players: players.map((p) => ({ id: p.id, name: p.name, isAI: p.isAI, roleId: setup.assignment[p.id]!, alive: true })),
    ready: [],
    moves: {},
    hideDecided: [],
    killers: [],
    deaths: [],
    visits: [],
    hidden: {},
    holders: {},
    finds: [],
    searches: [],
    pending: {},
    revealed: [],
    alerts: [],
    messages: [],
    votes: {},
    candidates: null,
    result: null,
  };
}

const fail = (error: MysteryError): MysteryActionResult => ({ ok: false, error });
const ok = (state: MysteryState): MysteryActionResult => ({ ok: true, state });

function theCase(s: MysteryState) {
  return s.scenario.culprits.find((c) => c.roleId === s.setup.culprit)!;
}

/** 범인 쪽(범인 + 이 사건의 공범) 배역인가 */
function culpritSide(s: MysteryState, playerId: string): boolean {
  const role = s.players.find((p) => p.id === playerId)?.roleId;
  const c = theCase(s);
  return role === c.roleId || (c.accompliceRoleId !== undefined && role === c.accompliceRoleId);
}

function playerByRole(s: MysteryState, roleId: string | undefined): string | null {
  return roleId === undefined ? null : (s.players.find((p) => p.roleId === roleId)?.id ?? null);
}

/** 이번 라운드에 이 장소에서 찾을 수 있는 단서 (이번 사건, 풀린 라운드, 숨겨지지 않음) */
function cluesAt(s: MysteryState, locationId: string): string[] {
  return cluesFor(s.scenario, s.setup.culprit)
    .filter((c) => c.round <= s.round && s.setup.placements[c.id] === locationId && !(c.id in s.hidden))
    .map((c) => c.id);
}

/**
 * 이 사람이 지금 행동으로 찾을 수 있는 단서와 숨은 자리. 서버가 판정 AI 에 이것만 넘긴다(다른 장소·정답은 넘기지 않는다).
 * 이미 가진 단서는 빠진다
 */
export function searchCandidates(s: MysteryState, playerId: string): { id: string; spot: string; text: string }[] {
  const loc = s.moves[playerId];
  if (s.phase !== 'investigate' || !loc) return [];
  return cluesAt(s, loc)
    .filter((id) => !s.holders[id]?.includes(playerId))
    .map((id) => {
      const c = s.scenario.clues.find((x) => x.id === id)!;
      return { id, spot: c.spots[loc] ?? '', text: c.text };
    });
}

function triesUsed(s: MysteryState, playerId: string): number {
  return s.searches.filter((x) => x.round === s.round && x.playerId === playerId).length;
}

function triesLeft(s: MysteryState, playerId: string): number {
  return Math.max(0, SEARCH_TRIES[s.difficulty] - triesUsed(s, playerId));
}

/** 범인이 숨길 수 있는 단서: 그 장소에 있고 아직 아무도 안 가진 것 */
function hideable(s: MysteryState, locationId: string): string[] {
  return cluesAt(s, locationId).filter((id) => !(s.holders[id]?.length));
}

/** 숨기기를 정해야 하는 사람 = 이번 판 범인 쪽 중 실제로 있는 사람 */
function hiders(s: MysteryState): string[] {
  return s.players.filter((p) => p.alive && culpritSide(s, p.id)).map((p) => p.id);
}

const alive = (s: MysteryState) => s.players.filter((p) => p.alive);

export function hardOptions(s: Scenario): { evidence: string[]; method: string[] } | null {
  if (!supportsHard(s)) return null;
  // 모든 사건의 보기를 섞어서 보여 준다: 이번 사건의 보기만 보이면 범인이 누군지 드러난다
  const union = (k: 'evidence' | 'method') => [...new Set(s.culprits.flatMap((c) => c.hard![k].options))].sort();
  return { evidence: union('evidence'), method: union('method') };
}

function enter(s: MysteryState, phase: MysteryPhase): MysteryState {
  const next: MysteryState = { ...s, phase, ready: [] };
  if (phase === 'investigate') {
    next.round = s.round + 1;
    next.moves = {};
    next.pending = {};
    next.hideDecided = [];
    next.killers = [];
  }
  if (phase === 'accuse') {
    next.votes = {};
    next.candidates = null;
  }
  return next;
}

/**
 * 조사 끝: 단서는 행동마다 이미 찾았다(searchResult). 여기서는 같은 장소에 있던 사람 기록·결정적 단서 알림·살인을 정한다.
 * 판정을 기다리던 행동은 버린다
 */
function resolveInvestigation(s: MysteryState): MysteryState {
  const holders = s.holders;
  const finds = s.finds;
  const visits = [...s.visits];
  for (const p of s.players) {
    const loc = s.moves[p.id];
    if (loc) visits.push({ round: s.round, playerId: p.id, locationId: loc });
  }
  let alerts = s.alerts;
  if (s.round < s.scenario.rounds) {
    const pointsTo = (id: string) => s.scenario.clues.find((c) => c.id === id)?.pointsTo;
    const finders = [
      ...new Set(
        finds
          .filter((f) => f.round === s.round)
          .filter((f) => pointsTo(f.clueId) === s.setup.culprit && !culpritSide(s, f.playerId))
          .map((f) => f.playerId),
      ),
    ];
    if (finders.length) alerts = [...alerts, { round: s.round, playerIds: finders }];
  }
  // 머피아: 살인을 고른 범인 쪽이 있는 장소에 범인 쪽이 아닌 생존자가 딱 한 명이면 그 사람이 죽는다
  let players = s.players;
  let revealed = s.revealed;
  const deaths = [...s.deaths];
  for (const k of s.killers) {
    const loc = s.moves[k];
    const there = players.filter((p) => p.alive && s.moves[p.id] === loc && !culpritSide(s, p.id));
    if (!loc || there.length !== 1) continue;
    const victim = there[0]!;
    players = players.map((p) => (p.id === victim.id ? { ...p, alive: false } : p));
    deaths.push({ round: s.round, playerId: victim.id, locationId: loc });
    // 시신과 함께 가진 단서가 발견된다
    const carried = Object.keys(holders).filter((id) => holders[id]!.includes(victim.id) && !revealed.some((r) => r.clueId === id));
    revealed = [...revealed, ...carried.map((clueId) => ({ clueId, by: victim.id }))];
  }
  const next = { ...s, holders, finds, visits, alerts, players, deaths, revealed, pending: {} };
  // 수사 쪽 생존자가 1명 이하면 범인 쪽 승리로 바로 끝난다
  if (s.murder && players.filter((p) => p.alive && !culpritSide(s, p.id)).length <= 1) return finish(next, null);
  return enter(next, 'discuss');
}

function afterDiscuss(s: MysteryState): MysteryState {
  return s.round >= s.scenario.rounds ? enter(s, 'accuse') : enter(s, 'investigate');
}

function majority(values: string[]): string | null {
  const count = new Map<string, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  const max = Math.max(0, ...count.values());
  const top = [...count.entries()].filter(([, n]) => n === max);
  return max > 0 && top.length === 1 ? top[0]![0] : null;
}

function tally(votes: Record<string, MysteryVote>): { top: string[]; max: number } {
  const count = new Map<string, number>();
  for (const v of Object.values(votes)) count.set(v.targetId, (count.get(v.targetId) ?? 0) + 1);
  const max = Math.max(0, ...count.values());
  return { top: max > 0 ? [...count.entries()].filter(([, n]) => n === max).map(([id]) => id) : [], max };
}

function resolveAccusation(s: MysteryState): MysteryState {
  const { top } = tally(s.votes);
  if (s.match === 'team' && s.phase === 'accuse' && top.length > 1) {
    // 동률이면 동률 후보끼리 재투표 한 번 (사용자 2026-10-20)
    return { ...s, phase: 'revote', ready: [], votes: {}, candidates: top };
  }
  return finish(s, top.length === 1 ? top[0]! : null);
}

function finish(s: MysteryState, accused: string | null): MysteryState {
  const c = theCase(s);
  const culpritId = playerByRole(s, c.roleId)!;
  const accompliceId = playerByRole(s, c.accompliceRoleId);
  const caught = accused === culpritId;
  const hardAnswer = c.hard ? { evidence: c.hard.evidence.answer, method: c.hard.method.answer } : null;
  const hardRight = (v: MysteryVote | undefined) =>
    s.difficulty !== 'hard' || (!!v && !!hardAnswer && v.evidence === hardAnswer.evidence && v.method === hardAnswer.method);

  let winners: string[];
  const investigators = s.players.filter((p) => !culpritSide(s, p.id)).map((p) => p.id);
  const side = s.players.filter((p) => culpritSide(s, p.id)).map((p) => p.id);
  if (s.match === 'team') {
    // 팀 답 = 지목한 사람들의 최다 답
    const voters = Object.values(s.votes);
    const teamHard =
      s.difficulty !== 'hard' ||
      (!!hardAnswer &&
        majority(voters.map((v) => v.evidence ?? '')) === hardAnswer.evidence &&
        majority(voters.map((v) => v.method ?? '')) === hardAnswer.method);
    winners = caught && teamHard ? investigators : side;
  } else {
    const right = investigators.filter((id) => s.votes[id]?.targetId === culpritId && hardRight(s.votes[id]));
    winners = caught ? right : [...right, ...side];
  }

  const goalsOf = (playerId: string) => {
    const role = s.scenario.roles.find((r) => r.id === s.players.find((p) => p.id === playerId)!.roleId)!;
    return (role.goals ?? []).filter((g) => s.holders[g.clueId]?.includes(playerId)).map((g) => g.id);
  };
  const raw = s.players.map((p) => {
    const onSide = culpritSide(s, p.id);
    const vote = s.votes[p.id];
    const correct = !onSide && vote?.targetId === culpritId;
    const hardCorrect = s.difficulty === 'hard' && correct && hardRight(vote);
    const goals = goalsOf(p.id);
    const escaped = onSide && !caught;
    const points =
      (correct ? MYSTERY_POINTS.correct : 0) +
      (hardCorrect ? MYSTERY_POINTS.hard : 0) +
      goals.length * MYSTERY_POINTS.goal +
      (escaped ? MYSTERY_POINTS.escaped : 0);
    const lines = s.messages.filter((m) => m.playerId === p.id).length;
    return { id: p.id, points, correct, hardCorrect, goals, escaped, chat: Math.min(lines * CHAT_EXP_PER_LINE, CHAT_EXP_CAP) };
  });
  const scores: MysteryScore[] = raw.map((r) => {
    const rank = 1 + raw.filter((x) => x.points > r.points).length;
    return { ...r, rank, exp: (MYSTERY_EXP_BY_RANK[rank - 1] ?? MYSTERY_EXP_REST) + r.chat };
  });
  const result: MysteryResult = { culpritId, accompliceId, accused, caught, winners, scores };
  return { ...s, phase: 'ended', ready: [], result };
}

function timeout(s: MysteryState): MysteryState {
  switch (s.phase) {
    case 'reading': return enter(s, 'opening');
    case 'opening': return enter(s, 'investigate');
    case 'investigate': return resolveInvestigation(s);
    case 'discuss': return afterDiscuss(s);
    case 'accuse':
    case 'revote': return resolveAccusation(s);
    case 'ended': return s;
  }
}

/** 오프닝(라운드 0)에 쓴 줄 수 */
function introLines(s: MysteryState, playerId: string): number {
  return s.messages.filter((m) => m.round === 0 && m.playerId === playerId).length;
}

/** 모두 준비하면 다음으로 (대본·오프닝·토론) */
function afterReady(s: MysteryState): MysteryState {
  // 죽은 사람은 기다리지 않는다
  if (!alive(s).every((p) => s.ready.includes(p.id))) return s;
  return timeout(s);
}

/**
 * 살아 있는 모두가 이동하고 [조사 마치기](ready)를 누르고, 범인 쪽이 정하고, 기다리는 판정이 없으면 시간 전에 끝난다.
 * 전에는 행동을 다 쓰면 끝나서, AI 가 금방 끝낸 판에서는 사람의 마지막 결과가 뜨자마자 토론으로 넘어갔다
 * (사용자 2026-10-23 "세번째 행동하면 결과 확인하기도 전에 꺼지는데")
 */
function afterInvestigateStep(s: MysteryState): MysteryState {
  const done = alive(s).every((p) => p.id in s.moves && s.ready.includes(p.id));
  const allDecided = hiders(s).every((id) => s.hideDecided.includes(id));
  return done && allDecided && Object.keys(s.pending).length === 0 ? resolveInvestigation(s) : s;
}

export function applyMystery(s: MysteryState, a: MysteryAction): MysteryActionResult {
  if (a.type === 'timeout') return s.phase === 'ended' ? fail('wrong_phase') : ok(timeout(s));
  const me = s.players.find((p) => p.id === a.playerId);
  if (!me) return fail('unknown_player');
  // 죽은 사람은 이동·대화·지목·공개를 못 한다 (준비는 눌러도 된다)
  if (!me.alive && a.type !== 'ready' && a.type !== 'unready') return fail('dead_actor');

  switch (a.type) {
    case 'ready':
    case 'unready': {
      // 조사 중 준비 = [조사 마치기]. 장소에 간 뒤에만 (사용자 2026-10-23)
      if (s.phase === 'investigate') {
        if (!(me.id in s.moves)) return fail('not_moved');
        const ready = s.ready.filter((id) => id !== me.id);
        if (a.type === 'ready') ready.push(me.id);
        return ok(afterInvestigateStep({ ...s, ready }));
      }
      if (s.phase !== 'reading' && s.phase !== 'opening' && s.phase !== 'discuss') return fail('wrong_phase');
      const ready = s.ready.filter((id) => id !== me.id);
      if (a.type === 'ready') ready.push(me.id);
      return ok(afterReady({ ...s, ready }));
    }
    case 'speak': {
      if (s.phase !== 'opening' && s.phase !== 'investigate' && s.phase !== 'discuss' && s.phase !== 'accuse' && s.phase !== 'revote') {
        return fail('wrong_phase');
      }
      const text = typeof a.text === 'string' ? a.text.trim() : '';
      if (text.length < 1 || text.length > MAX_TEXT) return fail('invalid_text');
      if (s.phase === 'opening' && introLines(s, me.id) >= OPENING_LINES) return fail('chat_limit');
      // 조사 중에는 같은 장소에 있는 사람끼리만 (사용자 2026-10-23). 장소를 고르기 전에는 말할 곳이 없다
      const place = s.phase === 'investigate' ? s.moves[me.id] : undefined;
      if (s.phase === 'investigate' && !place) return fail('not_moved');
      const line: MysteryMessage = { round: s.round, playerId: me.id, text, ...(place ? { locationId: place } : {}) };
      const next = { ...s, messages: [...s.messages, line] };
      if (s.phase === 'opening' && alive(next).every((p) => introLines(next, p.id) >= OPENING_LINES)) return ok(timeout(next));
      return ok(next);
    }
    case 'move': {
      if (s.phase !== 'investigate') return fail('wrong_phase');
      if (!s.scenario.map.locations.some((l) => l.id === a.locationId)) return fail('invalid_target');
      if (me.id in s.moves) return fail('already_moved');
      return ok(afterInvestigateStep({ ...s, moves: { ...s.moves, [me.id]: a.locationId } }));
    }
    case 'search': {
      if (s.phase !== 'investigate') return fail('wrong_phase');
      if (!s.moves[me.id]) return fail('not_moved');
      const text = typeof a.text === 'string' ? a.text.trim() : '';
      if (text.length < 1 || text.length > SEARCH_TEXT_MAX) return fail('invalid_text');
      if (me.id in s.pending) return fail('busy');
      if (triesLeft(s, me.id) === 0) return fail('no_tries');
      return ok({ ...s, pending: { ...s.pending, [me.id]: text } });
    }
    case 'searchResult': {
      if (s.phase !== 'investigate') return fail('wrong_phase');
      const text = s.pending[me.id];
      const loc = s.moves[me.id];
      if (text === undefined || !loc) return fail('not_moved');
      const { [me.id]: _, ...pending } = s.pending;
      if (a.failed) return ok({ ...s, pending });
      // 판정이 고른 단서가 지금 찾을 수 있는 것일 때만 준다 (그사이 숨겨졌거나 엉뚱한 id 면 못 찾은 것으로)
      const clueId = a.clueId !== null && searchCandidates(s, me.id).some((c) => c.id === a.clueId) ? a.clueId : null;
      const narration = String(a.narration ?? '').trim().slice(0, NARRATION_MAX);
      const search: MysterySearch = { round: s.round, playerId: me.id, locationId: loc, text, clueId, narration };
      let { holders, finds } = s;
      if (clueId) {
        holders = { ...holders, [clueId]: [...(holders[clueId] ?? []), me.id] };
        finds = [...finds, { clueId, playerId: me.id, round: s.round, locationId: loc }];
      }
      return ok(afterInvestigateStep({ ...s, pending, holders, finds, searches: [...s.searches, search] }));
    }
    case 'hide': {
      if (s.phase !== 'investigate') return fail('wrong_phase');
      if (!culpritSide(s, me.id)) return fail('wrong_role');
      const loc = s.moves[me.id];
      if (!loc) return fail('not_moved');
      if (s.hideDecided.includes(me.id)) return fail('already_decided');
      if (a.clueId !== null && !hideable(s, loc).includes(a.clueId)) return fail('invalid_target');
      const hidden = a.clueId === null ? s.hidden : { ...s.hidden, [a.clueId]: me.id };
      return ok(afterInvestigateStep({ ...s, hidden, hideDecided: [...s.hideDecided, me.id] }));
    }
    case 'kill': {
      if (s.phase !== 'investigate') return fail('wrong_phase');
      if (!s.murder) return fail('wrong_mode');
      if (!culpritSide(s, me.id)) return fail('wrong_role');
      if (!s.moves[me.id]) return fail('not_moved');
      if (s.hideDecided.includes(me.id)) return fail('already_decided');
      return ok(afterInvestigateStep({ ...s, killers: [...s.killers, me.id], hideDecided: [...s.hideDecided, me.id] }));
    }
    case 'reveal': {
      if (s.phase !== 'discuss' && s.phase !== 'accuse' && s.phase !== 'revote') return fail('wrong_phase');
      if (!s.holders[a.clueId]?.includes(me.id)) return fail('invalid_target');
      if (s.revealed.some((r) => r.clueId === a.clueId)) return ok(s);
      return ok({ ...s, revealed: [...s.revealed, { clueId: a.clueId, by: me.id }] });
    }
    case 'accuse': {
      if (s.phase !== 'accuse' && s.phase !== 'revote') return fail('wrong_phase');
      const pool = (s.candidates ?? s.players.map((p) => p.id)).filter((id) => s.players.find((p) => p.id === id)?.alive);
      if (!pool.includes(a.targetId) || a.targetId === me.id) return fail('invalid_target');
      const vote: MysteryVote = { targetId: a.targetId };
      if (s.difficulty === 'hard') {
        const opts = hardOptions(s.scenario)!;
        if (!a.evidence || !a.method || !opts.evidence.includes(a.evidence) || !opts.method.includes(a.method)) {
          return fail('invalid_answer');
        }
        vote.evidence = a.evidence;
        vote.method = a.method;
      }
      const next = { ...s, votes: { ...s.votes, [me.id]: vote } };
      return ok(alive(s).every((p) => p.id in next.votes) ? resolveAccusation(next) : next);
    }
  }
}

// ---- 보기 ----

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

export function getMysteryView(s: MysteryState, viewerId: string | null): MysteryView {
  const roleOf = (roleId: string) => s.scenario.roles.find((r) => r.id === roleId)!;
  const clueText = (id: string) => s.scenario.clues.find((c) => c.id === id)!.text;
  const me = viewerId === null ? undefined : s.players.find((p) => p.id === viewerId);
  const c = theCase(s);
  let you: MysteryView['you'] = null;
  if (me) {
    const role = roleOf(me.roleId);
    const side = culpritSide(s, me.id);
    const loc = s.moves[me.id] ?? null;
    const mine = s.finds.filter((f) => f.playerId === me.id);
    you = {
      roleId: role.id,
      keywords: [...role.keywords],
      secret: role.secret,
      goals: (role.goals ?? []).map((g) => ({ id: g.id, text: g.text, done: !!s.holders[g.clueId]?.includes(me.id) })),
      talk: [...(role.talk ?? [])],
      ask: [...(role.ask ?? [])],
      culprit: me.roleId === c.roleId,
      accomplice: c.accompliceRoleId !== undefined && me.roleId === c.accompliceRoleId,
      ...(side ? { case: { motive: c.motive, weapon: c.weapon, method: c.method, timeline: [...c.timeline], cover: [...(c.cover ?? [])] } } : {}),
      move: s.phase === 'investigate' ? loc : null,
      hideOptions:
        side && s.phase === 'investigate' && loc && !s.hideDecided.includes(me.id)
          ? hideable(s, loc).map((id) => ({ id, text: clueText(id) }))
          : [],
      hideDecided: s.hideDecided.includes(me.id),
      canKill: s.murder && side && s.phase === 'investigate' && !!loc && !s.hideDecided.includes(me.id),
      killing: s.phase === 'investigate' && s.killers.includes(me.id),
      introLeft: s.phase === 'opening' ? Math.max(0, OPENING_LINES - introLines(s, me.id)) : 0,
      hid: Object.entries(s.hidden).filter(([, by]) => by === me.id).map(([id]) => ({ id, text: clueText(id) })),
      clues: mine.map((f) => ({
        id: f.clueId,
        text: clueText(f.clueId),
        round: f.round,
        locationId: f.locationId,
        revealed: s.revealed.some((r) => r.clueId === f.clueId),
      })),
      seen: s.visits
        .filter((v) => v.playerId === me.id)
        .map((v) => ({
          round: v.round,
          locationId: v.locationId,
          with: s.visits.filter((o) => o.round === v.round && o.locationId === v.locationId && o.playerId !== me.id).map((o) => o.playerId),
        })),
      here: loc && s.phase === 'investigate' ? Object.keys(s.moves).filter((id) => id !== me.id && s.moves[id] === loc) : [],
      triesLeft: s.phase === 'investigate' ? triesLeft(s, me.id) : 0,
      searching: s.phase === 'investigate' ? (s.pending[me.id] ?? null) : null,
      searches: s.searches
        .filter((x) => x.playerId === me.id)
        .map((x) => ({
          round: x.round,
          locationId: x.locationId,
          text: x.text,
          narration: x.narration,
          clue: x.clueId ? { id: x.clueId, text: clueText(x.clueId) } : null,
        })),
      vote: s.votes[me.id] ?? null,
    };
  }
  // 장소 대화는 그 라운드에 그 장소에 있던 사람만 본다. 끝나면 모두 (관전자도 끝나기 전에는 못 본다)
  const wasThere = (m: MysteryMessage) => {
    if (!m.locationId) return true;
    if (s.phase === 'ended') return true;
    if (!me) return false;
    if (m.round === s.round && s.phase === 'investigate') return s.moves[me.id] === m.locationId;
    return s.visits.some((v) => v.round === m.round && v.playerId === me.id && v.locationId === m.locationId);
  };
  const ended = s.phase === 'ended' && s.result;
  return {
    viewerId: me ? me.id : null,
    story: {
      id: s.scenario.id,
      title: s.scenario.title,
      intro: s.scenario.intro,
      rounds: s.scenario.rounds,
      ...(s.scenario.lineup ? { lineup: s.scenario.lineup } : {}),
      map: { ...(s.scenario.map.image ? { image: s.scenario.map.image } : {}), locations: s.scenario.map.locations.map((l) => ({ ...l })) },
    },
    match: s.match,
    difficulty: s.difficulty,
    murder: s.murder,
    phase: s.phase,
    round: s.round,
    players: s.players.map((p) => {
      const r = roleOf(p.roleId);
      return { id: p.id, name: p.name, isAI: p.isAI, alive: p.alive, role: { id: r.id, name: r.name, profile: r.profile } };
    }),
    deaths: s.deaths.map((d) => ({ ...d })),
    you,
    ready: [...s.ready],
    moved: s.phase === 'investigate' ? Object.keys(s.moves) : [],
    voted: s.phase === 'accuse' || s.phase === 'revote' ? Object.keys(s.votes) : [],
    revealed: s.revealed.map((r) => ({ id: r.clueId, text: clueText(r.clueId), by: r.by })),
    alerts: s.alerts.map((a) => ({ round: a.round, playerIds: [...a.playerIds] })),
    messages: s.messages.filter(wasThere).map((m) => ({ ...m })),
    accuse: {
      candidates: s.candidates ? [...s.candidates] : null,
      options: s.difficulty === 'hard' ? hardOptions(s.scenario) : null,
    },
    result: ended
      ? {
          ...s.result!,
          winners: [...s.result!.winners],
          scores: s.result!.scores.map((x) => ({ ...x, goals: [...x.goals] })),
          culpritRoleId: c.roleId,
          motive: c.motive,
          weapon: c.weapon,
          method: c.method,
          timeline: [...c.timeline],
          ending: c.ending,
          hard: c.hard ? { evidence: c.hard.evidence.answer, method: c.hard.method.answer } : null,
          clues: cluesFor(s.scenario, s.setup.culprit).map((cl) => ({
            id: cl.id,
            text: cl.text,
            locationId: s.setup.placements[cl.id] ?? null,
            holders: [...(s.holders[cl.id] ?? [])],
            hidden: cl.id in s.hidden,
            pointsTo: cl.pointsTo,
          })),
          roles: s.players.map((p) => ({ playerId: p.id, roleId: p.roleId, secret: roleOf(p.roleId).secret })),
          votes: Object.fromEntries(Object.entries(s.votes).map(([k, v]) => [k, { ...v }])),
        }
      : null,
  };
}
