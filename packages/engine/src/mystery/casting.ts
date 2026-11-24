import { shuffle } from '../rng.js';
import type { PlayerSeat } from '../types.js';
import { validateScenario, type Scenario } from './scenario.js';
import type { MysteryConfig } from './types.js';

/**
 * 배역 고르기 (대본 읽기 전). 사람이 이야기의 배역 목록을 보고 각자 하나를 고른다
 * (design.md "배정" 2026-11-24 "배역은 스스로 정하도록"). 한 배역은 먼저 고른 한 사람만, 바꿀 수 있다.
 * 모두 고르면 끝. 시간이 다 되면 안 고른 사람을 남은 배역에 무작위로 넣는다(fillCasting).
 * 범인·단서 배치는 여기서 정하지 않는다 — 배역이 다 정해진 뒤 setupMystery 가 정한다. 그래서 고르는 동안 범인이 드러나지 않는다.
 *
 * 인원보다 배역이 많으면 빠질 수 있는 배역(optional)만 빠진다(기존 규칙). 그래서 빠질 수 있는 배역은
 * "인원 - 꼭 필요한 배역 수" 자리까지만 고를 수 있다. 그 자리가 차면 남은 빠질 수 있는 배역은 닫힌다.
 */

export interface CastingState {
  scenario: Scenario;
  players: PlayerSeat[];
  seed: number;
  /** playerId → roleId (고른 사람만) */
  picks: Record<string, string>;
}

export type CastingAction =
  | { type: 'pick'; playerId: string; roleId: string }
  /** 내 고르기를 되돌린다 ([다시 고르기]) */
  | { type: 'unpick'; playerId: string };

export type CastingError = 'unknown_player' | 'invalid_target' | 'role_taken' | 'role_closed';

export type CastingResult = { ok: true; state: CastingState } | { ok: false; error: CastingError };

export interface CastingView {
  /** 관전자·공개 보기는 null */
  viewerId: string | null;
  story: { id: string; title: string; intro: string };
  /** 배역 목록: 이름·공개 설정만 (진영·비밀·범인 후보 여부는 넣지 않는다) */
  roles: {
    id: string;
    name: string;
    profile: string;
    /** 고른 사람. 없으면 null */
    takenBy: string | null;
    /** 내가 지금 고를 수 있나 (내가 이미 고른 배역이면 true). 관전자는 늘 false */
    open: boolean;
  }[];
  players: { id: string; name: string; isAI: boolean; roleId: string | null }[];
  /** 이번 판에 맡는 배역 수 (= 인원) */
  seats: number;
}

export function createCasting(config: MysteryConfig): CastingState {
  const { scenario, players } = config;
  const ids = players.map((p) => p.id);
  if (new Set(ids).size !== ids.length) throw new Error('duplicate player id');
  const errs = validateScenario(scenario);
  if (errs.length) throw new Error(`invalid scenario: ${errs.join('; ')}`);
  const n = players.length;
  if (n < scenario.players.min || n > scenario.players.max) throw new Error(`players: ${scenario.players.min}~${scenario.players.max}, got ${n}`);
  return { scenario, players: players.map((p) => ({ ...p })), seed: config.seed, picks: {} };
}

/** 빠질 수 있는 배역을 고를 수 있는 자리 수 */
function optionalSlots(s: CastingState): number {
  return s.players.length - s.scenario.roles.filter((r) => !r.optional).length;
}

/** 이 사람이 이 배역을 지금 고를 수 있나 */
function canPick(s: CastingState, playerId: string, roleId: string): CastingError | null {
  const role = s.scenario.roles.find((r) => r.id === roleId);
  if (!role) return 'invalid_target';
  const holder = Object.keys(s.picks).find((id) => s.picks[id] === roleId);
  if (holder !== undefined && holder !== playerId) return 'role_taken';
  if (role.optional && holder !== playerId) {
    const optional = new Set(s.scenario.roles.filter((r) => r.optional).map((r) => r.id));
    const used = Object.entries(s.picks).filter(([id, r]) => id !== playerId && optional.has(r)).length;
    if (used >= optionalSlots(s)) return 'role_closed';
  }
  return null;
}

export function applyCasting(s: CastingState, a: CastingAction): CastingResult {
  if (!s.players.some((p) => p.id === a.playerId)) return { ok: false, error: 'unknown_player' };
  if (a.type === 'unpick') {
    const { [a.playerId]: _, ...picks } = s.picks;
    return { ok: true, state: { ...s, picks } };
  }
  const err = canPick(s, a.playerId, a.roleId);
  if (err) return { ok: false, error: err };
  return { ok: true, state: { ...s, picks: { ...s.picks, [a.playerId]: a.roleId } } };
}

/** 모두 골랐나 */
export function castingDone(s: CastingState): boolean {
  return s.players.every((p) => p.id in s.picks);
}

/**
 * 시간이 다 됐을 때: 고른 배역은 그대로, 안 고른 사람은 남은 배역에 무작위로.
 * 꼭 필요한 배역을 먼저 채우고, 자리가 남으면 빠질 수 있는 배역 중 무작위. 같은 seed 면 같은 결과
 */
export function fillCasting(s: CastingState): Record<string, string> {
  const taken = new Set(Object.values(s.picks));
  const left = s.players.filter((p) => !(p.id in s.picks)).map((p) => p.id);
  const free = s.scenario.roles.filter((r) => !taken.has(r.id));
  let st = s.seed >>> 0;
  let optional: string[];
  [optional, st] = shuffle(free.filter((r) => r.optional).map((r) => r.id), st);
  const pool = [...free.filter((r) => !r.optional).map((r) => r.id), ...optional].slice(0, left.length);
  let order: string[];
  [order, st] = shuffle(pool, st);
  return { ...s.picks, ...Object.fromEntries(left.map((id, i) => [id, order[i]!])) };
}

export function getCastingView(s: CastingState, viewerId: string | null): CastingView {
  const me = viewerId === null ? undefined : s.players.find((p) => p.id === viewerId);
  return {
    viewerId: me ? me.id : null,
    story: { id: s.scenario.id, title: s.scenario.title, intro: s.scenario.intro },
    roles: s.scenario.roles.map((r) => ({
      id: r.id,
      name: r.name,
      profile: r.profile,
      takenBy: Object.keys(s.picks).find((id) => s.picks[id] === r.id) ?? null,
      open: me ? canPick(s, me.id, r.id) === null : false,
    })),
    players: s.players.map((p) => ({ id: p.id, name: p.name, isAI: p.isAI, roleId: s.picks[p.id] ?? null })),
    seats: s.players.length,
  };
}
