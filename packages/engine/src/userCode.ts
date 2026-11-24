/**
 * 유저 코드: 프로필 카드에 찍히는 대문자·숫자 14자 (예: S60WBIJR6YYGQJ). 같은 프로필 ID면 늘 같은 값.
 * 웹(카드)과 서버(코드로 초대, 사용자 2026-10-28)가 같은 값을 쓰도록 여기 한 곳에 둔다.
 */
export const USER_CODE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export const USER_CODE_RE = /^[A-Z0-9]{14}$/;

/** FNV-1a */
export function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h;
}

export function idCode(id: string): string {
  let h = hashId(id);
  let out = '';
  for (let i = 0; i < 14; i++) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    out += USER_CODE_CHARS[(h >>> 0) % USER_CODE_CHARS.length];
  }
  return out;
}

/** 사람이 친 코드를 맞춘다: 앞뒤 공백·가운데 공백을 빼고 대문자로. 형식이 아니면 null */
export function normalizeUserCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const c = raw.replace(/\s+/g, '').toUpperCase();
  return USER_CODE_RE.test(c) ? c : null;
}
