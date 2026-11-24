import { cluesAt, culpritSide, enter, fail, hideable, hiders, ok, triesLeft } from './rules.js';
import {
  NARRATION_MAX,
  SEARCH_TEXT_MAX,
  type MysteryAction,
  type MysteryActionResult,
  type MysteryPlayer,
  type MysterySearch,
  type MysteryState,
} from './types.js';

// 조사 라운드: 이동·행동 글·판정 결과·숨기기·살인, 그리고 라운드 마감(같은 장소 기록·알림·살인 처리)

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

/**
 * 조사 끝: 단서는 행동마다 이미 찾았다(searchResult). 여기서는 같은 장소에 있던 사람 기록을 정한다.
 * 판정을 기다리던 행동은 버린다
 */
export function resolveInvestigation(s: MysteryState): MysteryState {
  const holders = s.holders;
  const finds = s.finds;
  const visits = [...s.visits];
  for (const p of s.players) {
    const loc = s.moves[p.id];
    if (loc) visits.push({ round: s.round, playerId: p.id, locationId: loc });
  }
  return enter({ ...s, holders, finds, visits, pending: {} }, 'discuss');
}

/**
 * 모두가 이동하고 [조사 마치기](ready)를 누르고, 범인 쪽이 정하고, 기다리는 판정이 없으면 시간 전에 끝난다.
 * 전에는 행동을 다 쓰면 끝나서, AI 가 금방 끝낸 판에서는 사람의 마지막 결과가 뜨자마자 토론으로 넘어갔다
 * (사용자 2026-10-23 "세번째 행동하면 결과 확인하기도 전에 꺼지는데")
 */
export function afterInvestigateStep(s: MysteryState): MysteryState {
  const done = s.players.every((p) => p.id in s.moves && s.ready.includes(p.id));
  const allDecided = hiders(s).every((id) => s.hideDecided.includes(id));
  return done && allDecided && Object.keys(s.pending).length === 0 ? resolveInvestigation(s) : s;
}

type InvestigateAction = Extract<MysteryAction, { type: 'move' | 'search' | 'searchResult' | 'hide' }>;

/** 조사 단계의 행동 하나 (applyMystery 가 살아 있는 플레이어 확인 뒤 넘긴다) */
export function investigate(s: MysteryState, me: MysteryPlayer, a: InvestigateAction): MysteryActionResult {
  switch (a.type) {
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
  }
}
