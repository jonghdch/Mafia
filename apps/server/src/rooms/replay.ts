import { teamOf, type GameMode } from '@mafia/engine';
import type { GameSession } from '../game/GameSession.js';
import { getReplayStore, type Outcome3 } from '../replay/ReplayStore.js';
import type { MafiaState } from '../state.js';
import type { Human } from './membership.js';

/**
 * 끝난 판을 사건 일지에 저장하고 saved(번호)로 알린다. 실패해도 방은 계속 돈다.
 * saved 는 접속 중인 사람에게 번호를 보내는 쪽이며, 저장과 같은 try 안에서 부른다.
 */
export function saveReplay(session: GameSession, humans: Iterable<Human>, st: MafiaState, saved: (id: number) => void) {
  try {
    const data = session.replayData();
    const result = session.snapshot.result;
    if (!result) return;
    const participants = [...humans].flatMap((h) => {
      const p = data.players.find((x) => x.id === h.seatId);
      if (!p) return [];
      const outcome: Outcome3 = result === 'draw' ? 'draw' : teamOf(p.role) === result ? 'win' : 'loss';
      return [{ profileId: h.profileId, seatId: h.seatId, role: p.role, outcome }];
    });
    const id = getReplayStore().save({
      endedAt: Date.now(),
      mode: st.mode as GameMode,
      visibility: st.visibility === 'private' ? 'private' : 'public',
      theme: st.theme,
      result,
      days: data.days,
      players: data.players,
      log: data.log,
      participants,
    });
    saved(id);
  } catch (e) {
    console.error('replay: save failed', e);
  }
}
