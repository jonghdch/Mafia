import type { CastingView, MysteryAnswer, MysteryView } from '@mafia/engine';

/** 봇이 서버에 요청할 수 있는 것. 서버가 봇 자리 id 를 붙여 엔진에 넘긴다 */
export type MysteryBotAction =
  | { type: 'ready' }
  | { type: 'speak'; text: string }
  | { type: 'move'; locationId: string }
  /** 조사 행동 글. 판정은 서버가 사람과 똑같이 한다 */
  | { type: 'search'; text: string }
  | { type: 'reveal'; clueId: string }
  /** 범인 쪽이 아니면 답이 있어야 한다 */
  | { type: 'accuse'; targetId: string; answer?: MysteryAnswer };

/**
 * 테스트 이야기에서만 쓰는 임시 봇 (실제 이야기는 사람만, 사용자 2026-10-20).
 * 자기 보기(view)만 받는다. 한 단계에서 여러 번 물어볼 수 있다 — 이미 한 일은 다시 하지 않는다.
 */
export interface MysteryBot {
  decide(view: MysteryView): MysteryBotAction | MysteryBotAction[] | null;
  /** 배역 고르기: 맡을 배역 id. 아직 안 고르거나 이미 골랐으면 null */
  cast?(view: CastingView): string | null;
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

const ANSWERS: MysteryAnswer[] = [
  { motive: '돈 문제', means: '손에 잡히는 물건', method: '몰래 다가가 해쳤다' },
  { motive: '오래된 원한', means: '독', method: '음료에 몰래 탔다' },
];
/** 봇이 한 라운드에 뒤지는 횟수 */
const BOT_TRIES = 3;
const DISCUSS = ['저는 그 시간에 다른 곳에 있었어요.', '이 단서, 좀 이상하지 않아요?', '누가 서재 근처에 갔었죠?', '조금 더 들어 봐요.'];

export function createMysteryBot(rand: Rand = Math.random): MysteryBot {
  return {
    // 사람이 모두 고른 뒤 남은 배역에서 무작위로만 고른다 (AI 는 머더 미스터리 참여자가 아니라 테스트용 자리, 2026-11-24)
    cast(v) {
      const me = v.players.find((p) => p.id === v.viewerId);
      if (!me || me.roleId !== null) return null;
      if (v.players.some((p) => !p.isAI && p.roleId === null)) return null;
      return pick(v.roles.filter((r) => r.open && r.takenBy === null), rand)?.id ?? null;
    },
    decide(v) {
      const me = v.players.find((p) => p.id === v.viewerId);
      const you = v.you;
      if (!me || !you) return null;
      const ready = v.ready.includes(me.id);
      switch (v.phase) {
        case 'reading':
          return ready ? null : { type: 'ready' };
        case 'opening': {
          // 봇 소개는 두 줄: 첫 줄은 배역, 둘째 줄은 연기 도우미 대사. 사람은 줄 수 제한이 없다 (사용자 2026-11-25)
          const said = v.messages.filter((m) => m.round === 0 && m.playerId === me.id).length;
          if (said === 0) return { type: 'speak', text: `저는 ${me.role.name}입니다. ${me.role.profile}` };
          if (said === 1) return { type: 'speak', text: pick(you.talk, rand) ?? '잘 부탁드려요.' };
          return ready ? null : { type: 'ready' };
        }
        case 'investigate': {
          if (!v.moved.includes(me.id)) {
            const loc = pick(v.story.map.locations, rand);
            return loc ? { type: 'move', locationId: loc.id } : null;
          }
          // 한 번에 하나씩. 결과가 오면 서버가 다시 묻는다. 횟수 제한은 없지만 봇은 라운드마다 BOT_TRIES 번만
          const tried = new Set(you.searches.filter((x) => x.round === v.round).map((x) => x.text));
          if (tried.size < BOT_TRIES && you.searching === null) {
            const text = pick(SEARCH_LINES.filter((t) => !tried.has(t)), rand);
            if (text) return { type: 'search', text };
          }
          // 뒤질 만큼 뒤지고 판정도 다 받았으면 [토론하기]. 라운드는 사람까지 모두 눌러야 일찍 끝난다 (사용자 2026-10-23)
          if (you.searching === null && !ready) return { type: 'ready' };
          return null;
        }
        case 'discuss': {
          // 마지막 토론은 준비가 없으니 이번 라운드에 말했는지로 멈춘다
          const spoke = v.messages.some((m) => m.playerId === me.id && m.round === v.round && !m.locationId);
          if (ready || spoke) return null;
          const out: MysteryBotAction[] = [];
          // 범인 쪽이 아니면 가진 단서 하나를 공개해 본다
          const hidden = you.clues.filter((c) => !c.revealed);
          const clue = !you.culprit && !you.accomplice ? pick(hidden, rand) : undefined;
          if (clue) out.push({ type: 'reveal', clueId: clue.id });
          out.push({ type: 'speak', text: pick(DISCUSS, rand)! });
          // 마지막 토론은 방장이 넘긴다
          if (!v.lastRound) out.push({ type: 'ready' });
          return out;
        }
        case 'accuse': {
          if (v.voted.includes(me.id)) return null;
          const pool = v.players.map((p) => p.id).filter((id) => id !== me.id);
          const target = pick(pool, rand);
          if (!target) return null;
          // 임시 봇은 추리하지 않는다: 흔한 답을 적는다 (사용자 2026-11-17 지목 답)
          const writes = !you.culprit && !you.accomplice;
          return { type: 'accuse', targetId: target, ...(writes ? { answer: pick(ANSWERS, rand)! } : {}) };
        }
        default:
          return null;
      }
    },
  };
}
