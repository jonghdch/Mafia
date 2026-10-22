import type { MysteryView } from '@mafia/engine';

/** 봇이 서버에 요청할 수 있는 것. 서버가 봇 자리 id 를 붙여 엔진에 넘긴다 */
export type MysteryBotAction =
  | { type: 'ready' }
  | { type: 'speak'; text: string }
  | { type: 'move'; locationId: string }
  /** 조사 행동 글. 판정은 서버가 사람과 똑같이 한다 */
  | { type: 'search'; text: string }
  | { type: 'hide'; clueId: string | null }
  | { type: 'kill' }
  | { type: 'reveal'; clueId: string }
  | { type: 'accuse'; targetId: string; evidence?: string; method?: string };

/**
 * 테스트 이야기에서만 쓰는 임시 봇 (실제 이야기는 사람만, 사용자 2026-10-20).
 * 자기 보기(view)만 받는다. 한 단계에서 여러 번 물어볼 수 있다 — 이미 한 일은 다시 하지 않는다.
 */
export interface MysteryBot {
  decide(view: MysteryView): MysteryBotAction | MysteryBotAction[] | null;
}

type Rand = () => number;
const pick = <T>(items: readonly T[], rand: Rand): T | undefined => items[Math.floor(rand() * items.length)];

/**
 * 조사 행동: 봇은 숨은 자리를 모르니 저택에 흔한 자리를 골라 뒤진다 (사용자 2026-10-23 새 조사 방식).
 * 맞는 자리면 사람처럼 찾고, 아니면 못 찾는다
 */
export const SEARCH_LINES = [
  '책상 서랍을 열어 본다',
  '선반 위를 훑어본다',
  '바닥을 쭈그려 앉아 살핀다',
  '상자 안을 들여다본다',
  '침대 밑을 살핀다',
  '찬장 안쪽을 본다',
  '화단 흙을 살핀다',
  '공구함을 열어 본다',
  '벽난로 옆을 살핀다',
  '탁자 위 서류를 넘겨 본다',
  '옷장 속을 뒤진다',
  '창문 걸쇠를 살핀다',
];

const DISCUSS = ['저는 그 시간에 다른 곳에 있었어요.', '이 단서, 좀 이상하지 않아요?', '누가 서재 근처에 갔었죠?', '조금 더 들어 봐요.'];

export function createMysteryBot(rand: Rand = Math.random): MysteryBot {
  return {
    decide(v) {
      const me = v.players.find((p) => p.id === v.viewerId);
      const you = v.you;
      if (!me || !you || !me.alive) return null;
      const ready = v.ready.includes(me.id);
      switch (v.phase) {
        case 'reading':
          return ready ? null : { type: 'ready' };
        case 'opening':
          // 소개는 두 줄까지: 첫 줄은 배역, 둘째 줄은 연기 도우미 대사 (사용자 2026-10-20)
          if (you.introLeft >= 2) return { type: 'speak', text: `저는 ${me.role.name}입니다. ${me.role.profile}` };
          if (you.introLeft === 1) return { type: 'speak', text: pick(you.talk, rand) ?? '잘 부탁드려요.' };
          return ready ? null : { type: 'ready' };
        case 'investigate': {
          if (!v.moved.includes(me.id)) {
            const loc = pick(v.story.map.locations, rand);
            return loc ? { type: 'move', locationId: loc.id } : null;
          }
          // 머피아면 가끔 살인을 시도한다
          if (you.canKill && rand() < 0.4) return { type: 'kill' };
          if ((you.culprit || you.accomplice) && !you.hideDecided) {
            const clue = rand() < 0.5 ? pick(you.hideOptions, rand) : undefined;
            return { type: 'hide', clueId: clue?.id ?? null };
          }
          // 한 번에 하나씩. 결과가 오면 서버가 다시 묻는다
          if (you.triesLeft > 0 && you.searching === null) {
            const tried = new Set(you.searches.filter((x) => x.round === v.round).map((x) => x.text));
            const text = pick(SEARCH_LINES.filter((t) => !tried.has(t)), rand);
            if (text) return { type: 'search', text };
          }
          // 행동을 다 쓰고(숨기기·살인도 정한 뒤) 판정도 다 받았으면 [조사 마치기]. 라운드는 사람까지 모두 마쳐야 일찍 끝난다 (사용자 2026-10-23)
          if (you.searching === null && !ready) return { type: 'ready' };
          return null;
        }
        case 'discuss': {
          if (ready) return null;
          const out: MysteryBotAction[] = [];
          // 범인 쪽이 아니면 가진 단서 하나를 공개해 본다
          const hidden = you.clues.filter((c) => !c.revealed);
          const clue = !you.culprit && !you.accomplice ? pick(hidden, rand) : undefined;
          if (clue) out.push({ type: 'reveal', clueId: clue.id });
          out.push({ type: 'speak', text: pick(DISCUSS, rand)! });
          out.push({ type: 'ready' });
          return out;
        }
        case 'accuse':
        case 'revote': {
          if (v.voted.includes(me.id)) return null;
          const pool = (v.accuse.candidates ?? v.players.filter((p) => p.alive).map((p) => p.id)).filter((id) => id !== me.id);
          const target = pick(pool, rand);
          if (!target) return null;
          const o = v.accuse.options;
          return {
            type: 'accuse',
            targetId: target,
            ...(o ? { evidence: pick(o.evidence, rand)!, method: pick(o.method, rand)! } : {}),
          };
        }
        default:
          return null;
      }
    },
  };
}
