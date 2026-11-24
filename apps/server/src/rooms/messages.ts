import type { SpecialRoles } from '@mafia/engine';
import type { ClientGameAction } from '../game/GameSession.js';
import type { ClientMysteryAction } from '../game/MysterySession.js';
import type { GAME_MESSAGES, MYSTERY_MESSAGES } from '../protocol.js';

// 클라이언트 메시지 입력 검사 (순수 함수). 어떤 메시지를 받는지는 MafiaRoom.registerMessages 가 정한다.

export function parseGameAction(type: (typeof GAME_MESSAGES)[number], msg: unknown): ClientGameAction | null {
  const o = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
  switch (type) {
    case 'ready':
    case 'unready':
      return { type };
    case 'mafiaTarget':
    case 'doctorProtect':
    case 'policeInvestigate':
      return typeof o.targetId === 'string' ? { type, targetId: o.targetId } : null;
    case 'speak':
      return typeof o.text === 'string' ? { type, text: o.text } : null;
    case 'suspect':
    case 'castVote':
      if (o.targetId === undefined || o.targetId === null) return { type, targetId: null };
      return typeof o.targetId === 'string' ? { type, targetId: o.targetId } : null;
    case 'finalVote':
      return typeof o.approve === 'boolean' ? { type, approve: o.approve } : null;
  }
}

export function parseMysteryAction(type: (typeof MYSTERY_MESSAGES)[number], msg: unknown): ClientMysteryAction | null {
  const o = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
  const str = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 200;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  switch (type) {
    case 'move':
      return str(o.locationId) ? { type, locationId: o.locationId as string } : null;
    case 'search':
      // 길이는 엔진이 다시 본다 (100자)
      return str(o.text) ? { type, text: o.text as string } : null;
    case 'reveal': {
      // 봉투에서 탁자로 끌어다 놓은 자리(x·y, %)는 있으면 둘 다 숫자 (사용자 2026-11-24). 범위는 엔진이 자른다
      if (!str(o.clueId)) return null;
      if (o.x === undefined && o.y === undefined) return { type, clueId: o.clueId as string };
      return num(o.x) && num(o.y) ? { type, clueId: o.clueId as string, x: o.x as number, y: o.y as number } : null;
    }
    case 'place':
      return str(o.itemId) && num(o.x) && num(o.y) ? { type, itemId: o.itemId as string, x: o.x as number, y: o.y as number } : null;
    case 'photo': {
      // 사진 찍을 영역(방 그림 위 %). 범위는 엔진이 맞춘다 (사용자 2026-11-24)
      const f = (o.frame && typeof o.frame === 'object' ? o.frame : null) as Record<string, unknown> | null;
      if (!f || !num(f.x) || !num(f.y) || !num(f.w) || !num(f.h)) return null;
      return { type, frame: { x: f.x as number, y: f.y as number, w: f.w as number, h: f.h as number } };
    }
    case 'addRound':
    case 'conclude':
      return { type };
    case 'pickRole':
      // 배역 고르기 (2026-11-24). roleId 가 null 이면 [다시 고르기]
      if (o.roleId === null) return { type, roleId: null };
      return str(o.roleId) ? { type, roleId: o.roleId as string } : null;
    case 'accuse':
      if (!str(o.targetId)) return null;
      // 지목 답(동기·수단·수법). 있으면 세 칸 모두 글이어야 한다. 길이·필요 여부는 엔진이 본다 (100자)
      if (o.answer === undefined) return { type, targetId: o.targetId as string };
      {
        const a = (o.answer && typeof o.answer === 'object' ? o.answer : null) as Record<string, unknown> | null;
        const text = (v: unknown) => typeof v === 'string' && v.length <= 200;
        if (!a || !text(a.motive) || !text(a.means) || !text(a.method)) return null;
        return { type, targetId: o.targetId as string, answer: { motive: a.motive as string, means: a.means as string, method: a.method as string } };
      }
  }
}

/** 직업 구성 입력: null/없음 = 인원표, 숫자 셋 = 직접 정함, 그 밖은 undefined(잘못됨). 맞는지는 rolesFit 이 본다 */
export function parseRoles(raw: unknown): SpecialRoles | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const ok = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 8;
  return ok(o.mafia) && ok(o.doctor) && ok(o.police) ? { mafia: o.mafia, doctor: o.doctor, police: o.police } : undefined;
}
