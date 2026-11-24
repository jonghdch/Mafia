import { cluesAt, enter, fail, ok } from './rules.js';
import {
  NARRATION_MAX,
  SEARCH_TEXT_MAX,
  type MysteryAction,
  type MysteryActionResult,
  type MysteryPlayer,
  type MysterySearch,
  type MysteryState,
} from './types.js';

// 조사 라운드: 이동·행동 글·판정 결과, 그리고 라운드 마감

/**
 * 이 사람이 지금 행동으로 찾을 수 있는 단서와 숨은 자리. 서버가 판정 AI 에 이것만 넘긴다(다른 장소·정답은 넘기지 않는다).
 * 단서는 하나뿐이라 누가 이미 찾았으면 빠진다 (사용자 2026-11-24 "단서나 찍은 사진은 무조건 1개여야하고 복제되지 않아야해")
 */
export function searchCandidates(s: MysteryState, playerId: string): { id: string; spot: string; text: string }[] {
  const loc = s.moves[playerId];
  if (s.phase !== 'investigate' || !loc) return [];
  return cluesAt(s, loc)
    .filter((id) => !(id in s.holder))
    .map((id) => {
      const c = s.scenario.clues.find((x) => x.id === id)!;
      return { id, spot: c.spots[loc] ?? '', text: c.text };
    });
}

/** 조사 끝: 단서는 행동마다 이미 찾았다(searchResult). 판정을 기다리던 행동은 버린다 */
export function resolveInvestigation(s: MysteryState): MysteryState {
  return enter({ ...s, pending: {} }, 'discuss');
}

/**
 * 모두가 장소에 가서 [토론하기](ready)를 누르고, 기다리는 판정이 없으면 시간 전에 끝난다.
 * 판정을 기다리는 동안 끝나면 사람의 마지막 결과가 뜨자마자 토론으로 넘어간다 (사용자 2026-10-23)
 */
export function afterInvestigateStep(s: MysteryState): MysteryState {
  const done = s.players.every((p) => p.id in s.moves && s.ready.includes(p.id));
  return done && Object.keys(s.pending).length === 0 ? resolveInvestigation(s) : s;
}

type InvestigateAction = Extract<MysteryAction, { type: 'move' | 'search' | 'searchResult' }>;

/** 조사 단계의 행동 하나 (applyMystery 가 살아 있는 플레이어 확인 뒤 넘긴다) */
export function investigate(s: MysteryState, me: MysteryPlayer, a: InvestigateAction): MysteryActionResult {
  switch (a.type) {
    case 'move': {
      if (s.phase !== 'investigate') return fail('wrong_phase');
      if (!s.scenario.map.locations.some((l) => l.id === a.locationId)) return fail('invalid_target');
      // 조사 중에는 장소를 자유롭게 옮긴다 (사용자 2026-11-19). 판정을 기다리는 동안은 그 장소에 있어야 한다
      if (me.id in s.pending) return fail('busy');
      if (s.moves[me.id] === a.locationId) return ok(s);
      const visit = { round: s.round, playerId: me.id, locationId: a.locationId };
      return ok(afterInvestigateStep({ ...s, moves: { ...s.moves, [me.id]: a.locationId }, visits: [...s.visits, visit] }));
    }
    case 'search': {
      if (s.phase !== 'investigate') return fail('wrong_phase');
      if (!s.moves[me.id]) return fail('not_moved');
      const text = typeof a.text === 'string' ? a.text.trim() : '';
      if (text.length < 1 || text.length > SEARCH_TEXT_MAX) return fail('invalid_text');
      if (me.id in s.pending) return fail('busy');
      return ok({ ...s, pending: { ...s.pending, [me.id]: text } });
    }
    case 'searchResult': {
      if (s.phase !== 'investigate') return fail('wrong_phase');
      const text = s.pending[me.id];
      const loc = s.moves[me.id];
      if (text === undefined || !loc) return fail('not_moved');
      const { [me.id]: _, ...pending } = s.pending;
      if (a.failed) return ok({ ...s, pending });
      // 판정이 고른 단서가 지금 찾을 수 있는 것일 때만 준다 (엉뚱한 id 거나 그사이 남이 찾았으면 못 찾은 것으로)
      const clueId = a.clueId !== null && searchCandidates(s, me.id).some((c) => c.id === a.clueId) ? a.clueId : null;
      const narration = String(a.narration ?? '').trim().slice(0, NARRATION_MAX);
      const search: MysterySearch = { round: s.round, playerId: me.id, locationId: loc, text, clueId, narration };
      let { holder, finds } = s;
      if (clueId) {
        holder = { ...holder, [clueId]: me.id };
        finds = [...finds, { clueId, playerId: me.id, round: s.round, locationId: loc }];
      }
      return ok(afterInvestigateStep({ ...s, pending, holder, finds, searches: [...s.searches, search] }));
    }
  }
}
