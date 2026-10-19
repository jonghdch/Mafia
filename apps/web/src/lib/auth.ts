import { idCode, type Profile } from "./profile";

/**
 * 로그인 기능(v1 M5)이 생기기 전까지는 아무도 로그인 상태가 아니다.
 * 브라우저에 프로필이 있어도 유저 코드는 없다 → 카드에는 대시 (사용자 결정 2026-10-19).
 */
export const LOGIN_AVAILABLE = false;

/** 카드에 찍는 유저 코드. 로그인 전이면 null */
export function userCode(profile: Profile | null): string | null {
  return LOGIN_AVAILABLE && profile ? idCode(profile.id) : null;
}
