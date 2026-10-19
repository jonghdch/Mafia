import type { PlayerView } from '@mafia/engine';

/** What a bot may ask the server to do. The server maps it to the engine with the bot's own seat id. */
export type BotAction =
  | { type: 'ready' }
  | { type: 'mafiaTarget'; targetId: string }
  | { type: 'doctorProtect'; targetId: string }
  | { type: 'policeInvestigate'; targetId: string }
  | { type: 'speak'; text: string }
  | { type: 'suspect'; targetId: string | null }
  | { type: 'castVote'; targetId: string | null }
  | { type: 'finalVote'; approve: boolean };

/**
 * Seam for the future LLM bot. It receives ONLY the seat's own `getPlayerView`
 * (never the full state) and is asked once per step (phase / day), so it can say
 * at most one line per chat phase. It may answer with several actions (e.g. a mark and a line).
 */
export interface Bot {
  decide(view: PlayerView): BotAction | BotAction[] | null | Promise<BotAction | BotAction[] | null>;
}

export type Rand = () => number;

function pick<T>(items: T[], rand: Rand): T | undefined {
  return items[Math.floor(rand() * items.length)];
}

/** 대화 단계에서 한 줄을 말할 확률 */
const SPEAK_CHANCE = 0.5;
const LINES = ['음...', '누가 수상한가요?', '저는 시민이에요.', '조금 더 지켜봐요.', '다들 어떻게 생각해요?'];
const LAST_WORDS = ['저는 아니에요. 믿어 주세요.', '억울해요. 다시 생각해 주세요.'];

/** Temporary random bot (replaced by the LLM bot later). */
export function createStubBot(rand: Rand = Math.random): Bot {
  const line = (): BotAction => ({ type: 'speak', text: pick(LINES, rand)! });
  return {
    decide(view) {
      const me = view.players.find((p) => p.id === view.viewerId);
      if (!me || !view.you) return null;
      const alive = view.players.filter((p) => p.alive);
      const mates = new Set(view.you.teammates ?? []);
      switch (view.phase) {
        case 'role_reveal':
          return { type: 'ready' };
        case 'night': {
          if (!me.alive) return null;
          if (view.you.role === 'mafia') {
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
        case 'free_talk':
          return me.alive && rand() < SPEAK_CHANCE ? line() : null;
        case 'discussion': {
          if (!me.alive) return null;
          const out: BotAction[] = [];
          if (view.mode === 'classic') {
            const t = pick(alive.filter((p) => p.id !== me.id && !mates.has(p.id)), rand);
            if (t) out.push({ type: 'suspect', targetId: t.id });
          }
          if (rand() < SPEAK_CHANCE) out.push(line());
          return out.length ? out : null;
        }
        case 'vote': {
          if (!me.alive) return null;
          const targets = alive.filter((p) => p.id !== me.id);
          if (targets.length === 0 || rand() < 0.2) return { type: 'castVote', targetId: null };
          return { type: 'castVote', targetId: pick(targets, rand)!.id };
        }
        case 'last_words':
          return me.alive && view.nominee === me.id ? { type: 'speak', text: pick(LAST_WORDS, rand)! } : null;
        case 'final_vote': {
          if (!me.alive || view.nominee === null || view.nominee === me.id) return null;
          // 마피아는 동료를 처형하지 않고, 나머지는 반반
          const approve = mates.has(view.nominee) ? false : rand() < 0.5;
          return { type: 'finalVote', approve };
        }
        default:
          return null;
      }
    },
  };
}
