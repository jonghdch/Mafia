import type { GameState, PlayerView, PublicPlayer } from './types.js';

function build(state: GameState, viewerId: string | null): PlayerView {
  const ended = state.phase === 'ended';
  const me = viewerId === null ? undefined : state.players.find((p) => p.id === viewerId);
  const players: PublicPlayer[] = state.players.map((p) => ({
    id: p.id,
    name: p.name,
    isAI: p.isAI,
    alive: p.alive,
    deathDay: p.deathDay,
    death: p.death,
    // 베이직은 처형된 사람의 직업을 바로 공개한다. 밤에 죽은 사람과 클래식 처형자는 끝날 때까지 비공개
    ...(ended || (state.mode === 'basic' && p.death === 'executed') ? { role: p.role } : {}),
  }));
  const suspicion: Record<string, number> = {};
  const roleCounts = { mafia: 0, doctor: 0, police: 0, citizen: 0 };
  for (const p of state.players) roleCounts[p.role]++;
  if (state.phase === 'discussion') {
    for (const target of Object.values(state.suspicion)) suspicion[target] = (suspicion[target] ?? 0) + 1;
  }
  return {
    viewerId,
    you: me
      ? {
          role: me.role,
          ...(me.role === 'mafia'
            ? { teammates: state.players.filter((p) => p.role === 'mafia' && p.id !== me.id).map((p) => p.id) }
            : {}),
          ...(me.role === 'police' ? { investigations: state.investigations.map((i) => ({ ...i })) } : {}),
          ...(() => {
            if (me.role !== 'mafia' && me.role !== 'doctor') return {};
            const nightActions = state.nightActionHistory
              .filter((a) => a.actorId === me.id)
              .map(({ actorId: _actorId, ...a }) => ({ ...a }));
            return nightActions.length ? { nightActions } : {};
          })(),
        }
      : null,
    players,
    mode: state.mode,
    roleCounts,
    phase: state.phase,
    day: state.day,
    messages: state.messages.map((m) => ({ ...m })),
    suspicion,
    mySuspect: viewerId !== null && state.phase === 'discussion' ? (state.suspicion[viewerId] ?? null) : null,
    nominee: state.nominee,
    lastNightResult: state.lastNightResult ? { killed: state.lastNightResult.killed } : null,
    lastVoteResult: state.lastVoteResult
      ? {
          executed: state.lastVoteResult.executed,
          nominee: state.lastVoteResult.nominee,
          tally: { ...state.lastVoteResult.tally },
        }
      : null,
    lastFinalVote: state.lastFinalVote ? { ...state.lastFinalVote } : null,
    result: state.result,
  };
}

/** Exactly what `playerId` may know. Unknown id yields the public view. */
export function getPlayerView(state: GameState, playerId: string): PlayerView {
  return build(state, playerId);
}

/** What a moderator/narrator may see: no roles until the game has ended. */
export function getPublicView(state: GameState): PlayerView {
  return build(state, null);
}
