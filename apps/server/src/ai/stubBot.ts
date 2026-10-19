import type { PlayerView } from '@mafia/engine';

/** What a bot may ask the server to do. The server maps it to the engine with the bot's own seat id. */
export type BotAction =
  | { type: 'ready' }
  | { type: 'mafiaTarget'; targetId: string }
  | { type: 'doctorProtect'; targetId: string }
  | { type: 'policeInvestigate'; targetId: string }
  | { type: 'speak'; text: string }
  | { type: 'castVote'; targetId: string | null };

/**
 * Seam for the future LLM bot. It receives ONLY the seat's own `getPlayerView`
 * (never the full state) and is asked once per step (phase / day / discussion turn).
 */
export interface Bot {
  decide(view: PlayerView): BotAction | null | Promise<BotAction | null>;
}

export type Rand = () => number;

function pick<T>(items: T[], rand: Rand): T | undefined {
  return items[Math.floor(rand() * items.length)];
}

/** Temporary random bot (replaced by the LLM bot later). */
export function createStubBot(rand: Rand = Math.random): Bot {
  return {
    decide(view) {
      const me = view.players.find((p) => p.id === view.viewerId);
      if (!me || !view.you) return null;
      const alive = view.players.filter((p) => p.alive);
      switch (view.phase) {
        case 'role_reveal':
          return { type: 'ready' };
        case 'night': {
          if (!me.alive) return null;
          if (view.you.role === 'mafia') {
            const mates = new Set(view.you.teammates ?? []);
            const t = pick(alive.filter((p) => p.id !== me.id && !mates.has(p.id)), rand);
            return t ? { type: 'mafiaTarget', targetId: t.id } : null;
          }
          if (view.you.role === 'doctor') {
            const t = pick(alive, rand);
            return t ? { type: 'doctorProtect', targetId: t.id } : null;
          }
          if (view.you.role === 'police') {
            const t = pick(alive.filter((p) => p.id !== me.id), rand);
            return t ? { type: 'policeInvestigate', targetId: t.id } : null;
          }
          return null;
        }
        case 'discussion':
          return me.alive && view.currentSpeaker === me.id ? { type: 'speak', text: '...' } : null;
        case 'vote': {
          if (!me.alive) return null;
          const targets = alive.filter((p) => p.id !== me.id);
          if (targets.length === 0 || rand() < 0.2) return { type: 'castVote', targetId: null };
          return { type: 'castVote', targetId: pick(targets, rand)!.id };
        }
        default:
          return null;
      }
    },
  };
}
