import { fail, ok } from './rules.js';
import type { MysteryAction, MysteryActionResult, MysteryPlayer, MysteryState, MysteryTablePiece } from './types.js';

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

/** 이 사람이 탁자에 낼 수 있는 자료인가: 내가 가진 단서 */
function owns(s: MysteryState, playerId: string, itemId: string): boolean {
  return s.holder[itemId] === playerId;
}

type RevealAction = Extract<MysteryAction, { type: 'reveal' }>;
type PlaceAction = Extract<MysteryAction, { type: 'place' }>;

/** 봉투 → 탁자. 이미 놓인 자료면 그대로 둔다(자리도 바꾸지 않는다) */
export function reveal(s: MysteryState, me: MysteryPlayer, a: RevealAction): MysteryActionResult {
  if (s.phase !== 'discuss' && s.phase !== 'accuse') return fail('wrong_phase');
  if (!owns(s, me.id, a.clueId)) return fail('invalid_target');
  if (s.table.some((p) => p.id === a.clueId)) return ok(s);
  const x = pos(a.x);
  const y = pos(a.y);
  const spot = x !== null && y !== null ? { x, y } : nextSpot(s.table.length);
  const piece: MysteryTablePiece = { id: a.clueId, by: me.id, ...spot };
  const revealed = s.revealed.some((r) => r.clueId === a.clueId) ? s.revealed : [...s.revealed, { clueId: a.clueId, by: me.id }];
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
