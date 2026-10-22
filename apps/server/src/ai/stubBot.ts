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
  | { type: 'finalVote'; approve: boolean }
  /** 밤에 마피아 동료에게 한 줄 (밤마다 한 번) */
  | { type: 'mafiaChat'; text: string };

/** 봇을 왜 불렀는지. 대화에 반응하는 봇은 'chat' 때 말할지 스스로 정한다 */
export interface BotContext {
  /** 'step' = 단계 시작, 'chat' = 새 공개 발언, 'pulse' = 잠잠한 대화를 스스로 다시 봄, 'mafiaChat' = 마피아 동료의 밤 대화 */
  trigger: 'step' | 'chat' | 'pulse' | 'mafiaChat';
  /** 이번 판 마피아 대화 (살아 있는 마피아만 받는다) */
  mafiaChat?: { from: string; text: string; day: number }[];
  /** 'chat' 일 때 봇을 깨운 공개 발언. toMe = 봇 이름이 들어 있다 */
  line?: { from: string; text: string; toMe: boolean };
}

/** 대화형 봇마다 다른 참여 성향. 세션이 반응 확률·줄 수·속도에 쓴다 */
export interface BotPace {
  /** 이름이 안 나온 사람 말 / AI 말에 반응해 볼 확률 */
  reactChance: number;
  reactChanceToAi: number;
  /** 대화 단계 하나에서 말하는 최대 줄 수 */
  linesPerStep: number;
  /** 읽고 생각하는 시간 (ms, 이 범위에서 무작위) */
  readMs: [number, number];
  /** 한 글자 치는 시간 (ms). 말을 올리기 전에 글자 수만큼 기다린다 */
  typeMsPerChar: number;
}

/**
 * A bot receives ONLY the seat's own `getPlayerView` (never the full state). It is asked once
 * per step (phase / day); bots that set `reactsToChat` are asked again when new public lines
 * arrive (the session caps how often). It may answer with several actions (e.g. a mark and a line).
 */
export interface Bot {
  /** true = 대화 단계에서 새 발언마다 다시 불러 달라 (LLM 봇) */
  readonly reactsToChat?: boolean;
  /** 대화형 봇의 참여 성향. 없으면 config 기본값 */
  readonly pace?: BotPace;
  decide(view: PlayerView, ctx?: BotContext): BotAction | BotAction[] | null | Promise<BotAction | BotAction[] | null>;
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
