import { expReward, type PlayerView } from "@mafia/engine";

/**
 * 내 경험치 합계. 프로필처럼 이 브라우저에만 둔다 — 로그인(v1 M5)이 생기면 서버 기록으로 옮긴다.
 * 판 보상 규칙은 엔진 `expReward` (사용자 2026-10-20).
 */
export const EXP_KEY = "mafia.exp.v1";

export function getExp(): number {
  try {
    const n: unknown = JSON.parse(window.localStorage.getItem(EXP_KEY) ?? "0");
    return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** 받은 EXP 를 합계에 더한다 */
export function addExp(n: number) {
  if (!Number.isInteger(n) || n <= 0) return;
  try {
    window.localStorage.setItem(EXP_KEY, String(getExp() + n));
  } catch {
    /* 저장소를 못 쓰면 이번 판 경험치는 남지 않는다 */
  }
}

/** 끝난 판의 내 보상을 더한다. 내 직업은 `you` 에서 가져온다 */
export function addGameExp(ended: PlayerView) {
  if (!ended.you || ended.viewerId === null) return;
  const players = ended.players.map((p) => (p.id === ended.viewerId ? { ...p, role: ended.you!.role } : p));
  const r = expReward({ result: ended.result, players, messages: ended.messages }, ended.viewerId);
  if (r) addExp(r.total);
}
