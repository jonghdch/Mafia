import { fail, ok } from './rules.js';
import type { MysteryAction, MysteryActionResult, MysteryFrame, MysteryPlayer, MysteryState, MysteryTablePiece } from './types.js';

// 토론 탁자: 봉투에서 끌어다 놓으면 공개가 끝나고, 놓인 자료는 누구나 옮길 수 있다 (사용자 2026-11-24).
// 탁자에 놓은 자료는 다시 가져갈 수 없다. 자리는 서버가 들고 있어 모두 같은 탁자를 본다 (Claude 판단)

/** 0~100 으로 자른다. 숫자가 아니면 null */
function pos(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v * 10) / 10)) : null;
}

/** 자리를 주지 않은 공개(키보드·봇): 놓인 순서대로 다섯 칸씩 줄을 채운다 */
function nextSpot(n: number): { x: number; y: number } {
  return { x: 12 + (n % 5) * 19, y: 16 + (Math.floor(n / 5) % 4) * 22 };
}

/** 이 사람이 탁자에 낼 수 있는 자료인가: 내가 가진 단서, 내가 찍은 사진 */
function owns(s: MysteryState, playerId: string, itemId: string): boolean {
  return s.holder[itemId] === playerId || s.photos.some((p) => p.id === itemId && p.playerId === playerId);
}

/**
 * 한 사람이 한 판에 찍을 수 있는 사진 수의 안전 상한. 필름 수는 정하지 않아 놀이에서는 제한이 없는 셈이고,
 * 상태가 끝없이 커지는 것만 막는다 (Claude 판단)
 */
export const PHOTO_SAFETY_MAX = 50;
/** 찍는 영역의 가장 작은 폭·높이(%) */
const FRAME_MIN = 5;

type RevealAction = Extract<MysteryAction, { type: 'reveal' }>;
type PlaceAction = Extract<MysteryAction, { type: 'place' }>;
type PhotoAction = Extract<MysteryAction, { type: 'photo' }>;

/** 봉투 → 탁자. 이미 놓인 자료면 그대로 둔다(자리도 바꾸지 않는다) */
export function reveal(s: MysteryState, me: MysteryPlayer, a: RevealAction): MysteryActionResult {
  if (s.phase !== 'discuss' && s.phase !== 'accuse') return fail('wrong_phase');
  if (!owns(s, me.id, a.clueId)) return fail('invalid_target');
  if (s.table.some((p) => p.id === a.clueId)) return ok(s);
  const x = pos(a.x);
  const y = pos(a.y);
  const spot = x !== null && y !== null ? { x, y } : nextSpot(s.table.length);
  const piece: MysteryTablePiece = { id: a.clueId, by: me.id, ...spot };
  // 공개된 단서 기록(엔딩·봇이 본다)은 단서만. 사진은 탁자에만 놓인다
  const isClue = s.holder[a.clueId] === me.id;
  const revealed = !isClue || s.revealed.some((r) => r.clueId === a.clueId) ? s.revealed : [...s.revealed, { clueId: a.clueId, by: me.id }];
  return ok({ ...s, revealed, table: [...s.table, piece] });
}

/** 탁자 위 자료 옮기기. 옮긴 자료는 맨 위로 */
export function place(s: MysteryState, _me: MysteryPlayer, a: PlaceAction): MysteryActionResult {
  if (s.phase !== 'discuss' && s.phase !== 'accuse') return fail('wrong_phase');
  const piece = s.table.find((p) => p.id === a.itemId);
  const x = pos(a.x);
  const y = pos(a.y);
  if (!piece || x === null || y === null) return fail('invalid_target');
  return ok({ ...s, table: [...s.table.filter((p) => p.id !== a.itemId), { ...piece, x, y }] });
}

/** 영역을 방 그림 안으로 맞춘다. 숫자가 아니면 null */
function frameOf(f: unknown): MysteryFrame | null {
  if (!f || typeof f !== 'object') return null;
  const o = f as Record<string, unknown>;
  const w = pos(o.w);
  const h = pos(o.h);
  const x = pos(o.x);
  const y = pos(o.y);
  if (w === null || h === null || x === null || y === null || w < FRAME_MIN || h < FRAME_MIN) return null;
  return { x: Math.min(x, 100 - w), y: Math.min(y, 100 - h), w, h };
}

/**
 * 사진 찍기 (사용자 2026-11-24): 조사 중 지금 있는 방에서. 사진은 단서처럼 한 장뿐이고 찍은 사람만 갖는다.
 * 플래시로 드러나는 현상은 아직 없다 (정하지 않음, 최소로)
 */
export function photo(s: MysteryState, me: MysteryPlayer, a: PhotoAction): MysteryActionResult {
  if (s.phase !== 'investigate') return fail('wrong_phase');
  const loc = s.moves[me.id];
  if (!loc) return fail('not_moved');
  const frame = frameOf(a.frame);
  if (!frame) return fail('invalid_target');
  if (s.photos.filter((p) => p.playerId === me.id).length >= PHOTO_SAFETY_MAX) return fail('invalid_target');
  const shot = { id: `photo-${s.photos.length + 1}`, playerId: me.id, round: s.round, locationId: loc, frame };
  return ok({ ...s, photos: [...s.photos, shot] });
}
