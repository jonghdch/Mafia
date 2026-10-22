import { setupMystery } from './scenario.js';
import { afterInvestigateStep, investigate, resolveInvestigation } from './investigation.js';
import { alive, enter, fail, introLines, ok, supportsHard } from './rules.js';
import {
  MURDER_MIN_PLAYERS,
  OPENING_LINES,
  type MysteryAction,
  type MysteryActionResult,
  type MysteryConfig,
  type MysteryMessage,
  type MysteryState,
} from './types.js';
import { accuse, resolveAccusation } from './voting.js';

/**
 * 머더 미스터리 한 판의 진행. 순수 함수만 — 시간·봇은 서버가 맡는다.
 * 규칙 = docs/features/murder-mystery/design.md "이미 정한 것", 구현 명세 = spec.md 4절.
 *
 * 이 파일 = 판 만들기 + 단계 흐름(applyMystery). 타입·상수 = types.ts, 조사 = investigation.ts,
 * 지목·끝내기 = voting.ts, 점수 = scoring.ts, 보기 = view.ts, 공통 규칙 조회 = rules.ts.
 */

// 공개 API (packages/engine/src/index.ts 가 이 파일을 통째로 내보낸다)
export * from './types.js';
export { supportsHard, hardOptions } from './rules.js';
export { searchCandidates } from './investigation.js';
export { MYSTERY_POINTS, MYSTERY_EXP_BY_RANK, MYSTERY_EXP_REST } from './scoring.js';
export { getMysteryView } from './view.js';

const MAX_TEXT = 500;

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

function afterDiscuss(s: MysteryState): MysteryState {
  return s.round >= s.scenario.rounds ? enter(s, 'accuse') : enter(s, 'investigate');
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

/** 모두 준비하면 다음으로 (대본·오프닝·토론) */
function afterReady(s: MysteryState): MysteryState {
  // 죽은 사람은 기다리지 않는다
  if (!alive(s).every((p) => s.ready.includes(p.id))) return s;
  return timeout(s);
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
    case 'move':
    case 'search':
    case 'searchResult':
    case 'hide':
    case 'kill':
      return investigate(s, me, a);
    case 'reveal': {
      if (s.phase !== 'discuss' && s.phase !== 'accuse' && s.phase !== 'revote') return fail('wrong_phase');
      if (!s.holders[a.clueId]?.includes(me.id)) return fail('invalid_target');
      if (s.revealed.some((r) => r.clueId === a.clueId)) return ok(s);
      return ok({ ...s, revealed: [...s.revealed, { clueId: a.clueId, by: me.id }] });
    }
    case 'accuse':
      return accuse(s, me, a);
  }
}
