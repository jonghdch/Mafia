/** 이번 판에 고른 캐릭터. 이 브라우저에만 두고 서버로는 보내지 않는다. */
const key = (code: string) => `mafia.character.${code.toUpperCase()}`;

/** "none" 은 "캐릭터 없이", null 은 아직 고르지 않음. */
export type Choice = string | "none" | null;

export function loadCharacter(code: string): Choice {
  try {
    return window.localStorage.getItem(key(code));
  } catch {
    return null;
  }
}

export function saveCharacter(code: string, choice: Exclude<Choice, null>) {
  try {
    window.localStorage.setItem(key(code), choice);
  } catch {
    /* 저장소를 못 써도 이번 접속 동안은 화면 상태로 쓴다 */
  }
}

export function clearCharacter(code: string) {
  try {
    window.localStorage.removeItem(key(code));
  } catch {
    /* 무시 */
  }
}
