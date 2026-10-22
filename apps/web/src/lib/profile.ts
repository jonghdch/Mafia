export const PROFILE_KEY = "mafia.profile.v1";

export const LIMITS = {
  nicknameMin: 2,
  nicknameMax: 10,
  charNameMin: 1,
  charNameMax: 12,
  introMax: 40,
  personalityMax: 200,
  maxCharacters: 10, // 임시값
} as const;

/** 업적 기능이 생기기 전까지 모두가 받는 칭호 */
export const DEFAULT_TITLE = "신입 주민";

export interface Character {
  id: string;
  name: string;
  intro: string;
  personality: string;
  photo: string | null;
}

export interface Profile {
  id: string;
  nickname: string;
  photo: string | null;
  characters: Character[];
  /** 로그인하지 않은 프로필. 로그인하면 false (사용자 2026-10-23 "게스트000000으로 번호 부여") */
  guest: boolean;
}

export function newId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const len = (s: string) => [...s].length;

const CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** 프로필 카드에 찍는 꾸밈용 코드번호(대문자·숫자 14자). 같은 ID면 늘 같은 값. */
function hashId(id: string): number {
  let h = 2166136261; // FNV-1a
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h;
}

export function idCode(id: string): string {
  let h = hashId(id);
  let out = "";
  for (let i = 0; i < 14; i++) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    out += CODE_CHARS[(h >>> 0) % CODE_CHARS.length];
  }
  return out;
}

/** 페르소나 카드 뒷면 스탯. 꾸밈용 고정 디자인이라 ID에서 값을 만든다 (사용자 2026-10-19). */
export const PERSONA_STAT_LABELS = ["HP", "STR", "INT", "LUK"] as const;

export function personaStats(id: string): { label: string; value: number }[] {
  let h = hashId(`stat:${id}`);
  return PERSONA_STAT_LABELS.map((label) => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return { label, value: 20 + ((h >>> 0) % 81) }; // 20~100
  });
}

/** 프로필 카드 오른쪽 위 카드 번호(01~99). 꾸밈용, 같은 ID면 늘 같은 값. */
export function idNumber(id: string): string {
  return String(((hashId(id) >>> 0) % 99) + 1).padStart(2, "0");
}

/** 에러 문구를 돌려준다. 유효하면 null. */
export function validateNickname(raw: string): string | null {
  const n = len(raw.trim());
  if (n < LIMITS.nicknameMin || n > LIMITS.nicknameMax) {
    return `닉네임은 ${LIMITS.nicknameMin}~${LIMITS.nicknameMax}자로 입력해 주세요.`;
  }
  return null;
}

export interface CharacterErrors {
  name?: string;
  intro?: string;
  personality?: string;
}

export function validateCharacter(c: Pick<Character, "name" | "intro" | "personality">): CharacterErrors {
  const errors: CharacterErrors = {};
  const n = len(c.name.trim());
  if (n < LIMITS.charNameMin || n > LIMITS.charNameMax) {
    errors.name = `이름은 ${LIMITS.charNameMin}~${LIMITS.charNameMax}자로 입력해 주세요.`;
  }
  if (len(c.intro) > LIMITS.introMax) {
    errors.intro = `한 줄 소개는 ${LIMITS.introMax}자까지 쓸 수 있어요.`;
  }
  if (len(c.personality) > LIMITS.personalityMax) {
    errors.personality = `성격·말투는 ${LIMITS.personalityMax}자까지 쓸 수 있어요.`;
  }
  return errors;
}

/** 게스트 닉네임: "게스트" + 숫자 6자리 (예: 게스트042917) */
export function guestNickname(): string {
  let n: number;
  try {
    n = crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000;
  } catch {
    n = Math.floor(Math.random() * 1_000_000);
  }
  return `게스트${String(n).padStart(6, "0")}`;
}

/** 프로필이 없거나 닉네임이 깨졌으면 게스트 프로필을 만든다. 예전 ID·페르소나가 있으면 그대로 둔다 (사건 일지가 ID 에 묶여 있다) */
export function guestProfile(from: Profile | null): Profile {
  return { id: from?.id ?? newId(), nickname: guestNickname(), photo: from?.photo ?? null, characters: from?.characters ?? [], guest: true };
}

export function hasValidProfile(p: Profile | null): p is Profile {
  return p !== null && validateNickname(p.nickname) === null;
}

const isStr = (v: unknown): v is string => typeof v === "string";
const photoOf = (v: unknown): string | null => (isStr(v) ? v : null);

function parseCharacter(v: unknown): Character | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!isStr(o.id) || !isStr(o.name)) return null;
  return {
    id: o.id,
    name: o.name,
    intro: isStr(o.intro) ? o.intro : "",
    personality: isStr(o.personality) ? o.personality : "",
    photo: photoOf(o.photo),
  };
}

/** 저장된 프로필. 없거나 깨졌거나 저장소를 못 쓰면 null. */
export function loadProfile(): Profile | null {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const o: unknown = JSON.parse(raw);
    if (typeof o !== "object" || o === null) return null;
    const r = o as Record<string, unknown>;
    if (!isStr(r.id) || !r.id || !isStr(r.nickname)) return null;
    const characters = Array.isArray(r.characters)
      ? r.characters.map(parseCharacter).filter((c): c is Character => c !== null)
      : [];
    // 로그인 기능 전에 만든 프로필에는 guest 가 없다 → 게스트 (실제 로그인 여부는 ProfileProvider 가 맞춘다)
    return { id: r.id, nickname: r.nickname, photo: photoOf(r.photo), characters, guest: r.guest !== false };
  } catch {
    return null;
  }
}

/** 저장에 성공하면 true. */
export function saveProfile(profile: Profile): boolean {
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

/** 저장소 쓰기가 실패했을 때 폼에 보여주는 안내. */
export const SAVE_FAILED_MESSAGE = "저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.";
