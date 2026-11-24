import { apiBase } from "./net";
import { normalizeUserCode } from "@mafia/engine";
import type { Profile } from "./profile";

/**
 * 로그인 기능이 생겼다 (사용자 2026-10-23). 로그인하지 않은 사람은 게스트 프로필로 쓴다.
 * 유저 코드는 로그인한 프로필에만 찍는다. 게스트 카드에는 대시 (사용자 결정 2026-10-19).
 */
export const LOGIN_AVAILABLE = true;

/**
 * 카드에 찍는 유저 코드 = 로그인한 계정의 코드(서버가 정함). 게스트면 null(카드에 대시).
 * 브라우저 프로필 ID 에서 만들던 코드는 남이 그 ID 를 대면 초대를 가로챌 수 있어 계정 코드로 바꿨다 (사용자 2026-10-28 "계정에 묶어야지").
 * 예전에 저장된 세션처럼 코드를 아직 모르면 null — 서버 확인(checkSession)이 채운다
 */
export function userCode(profile: Profile | null, account: AuthSession | null = loadAuth()): string | null {
  return LOGIN_AVAILABLE && profile && !profile.guest ? account?.code ?? null : null;
}

export const AUTH_KEY = "mafia.auth.v1";

export interface AuthSession {
  token: string;
  loginId: string;
  /** 계정 코드 (2026-10-28 부터 서버가 준다. 그 전에 저장된 세션에는 없다) */
  code?: string;
}

export function loadAuth(): AuthSession | null {
  try {
    const raw = window.localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (!(typeof o.token === "string" && o.token && typeof o.loginId === "string")) return null;
    const code = normalizeUserCode(o.code);
    return code ? { token: o.token, loginId: o.loginId, code } : { token: o.token, loginId: o.loginId };
  } catch {
    return null;
  }
}

export function saveAuth(s: AuthSession | null) {
  try {
    if (s) window.localStorage.setItem(AUTH_KEY, JSON.stringify(s));
    else window.localStorage.removeItem(AUTH_KEY);
  } catch {
    /* 저장소가 막히면 이번 접속 동안만 로그인 상태 */
  }
}

// ---- 입력 검사 (서버 apps/server/src/auth/routes.ts 와 같은 규칙) ----

export const AUTH_LIMITS = { loginIdMin: 4, loginIdMax: 20, passwordMin: 8, passwordMax: 64, emailMax: 254 } as const;

export function validateLoginId(v: string): string | null {
  if (v.length < AUTH_LIMITS.loginIdMin || v.length > AUTH_LIMITS.loginIdMax) {
    return `아이디는 ${AUTH_LIMITS.loginIdMin}~${AUTH_LIMITS.loginIdMax}자로 입력해 주세요.`;
  }
  if (!/^[a-z0-9_]+$/.test(v)) return "아이디는 영문 소문자, 숫자, 밑줄(_)만 쓸 수 있어요.";
  return null;
}

export function validatePassword(v: string): string | null {
  if (v.length < AUTH_LIMITS.passwordMin || v.length > AUTH_LIMITS.passwordMax) {
    return `비밀번호는 ${AUTH_LIMITS.passwordMin}~${AUTH_LIMITS.passwordMax}자로 입력해 주세요.`;
  }
  return null;
}

export function validateConfirm(password: string, confirm: string): string | null {
  return password === confirm ? null : "비밀번호가 서로 달라요.";
}

export function validateEmail(v: string): string | null {
  const e = v.trim();
  if (e.length > AUTH_LIMITS.emailMax || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return "이메일 주소를 확인해 주세요.";
  return null;
}

// ---- 서버 호출 ----

export type AuthError = "invalid_credentials" | "login_id_taken" | "invalid_token" | "too_many_requests" | "bad_request" | "network";

export const AUTH_ERROR_TEXT: Record<AuthError, string> = {
  // 아이디가 있는지 드러내지 않는다
  invalid_credentials: "아이디 또는 비밀번호가 맞지 않아요.",
  login_id_taken: "이미 쓰고 있는 아이디예요. 다른 아이디를 골라 주세요.",
  invalid_token: "링크가 만료됐거나 이미 쓴 링크예요. 비밀번호 재설정을 다시 요청해 주세요.",
  too_many_requests: "요청이 너무 많아요. 1분 뒤에 다시 시도해 주세요.",
  bad_request: "입력한 내용을 다시 확인해 주세요.",
  network: "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
};

export class AuthFailure extends Error {
  readonly code: AuthError;
  constructor(code: AuthError) {
    super(code);
    this.code = code;
  }
}

const KNOWN = new Set<string>(Object.keys(AUTH_ERROR_TEXT));

async function call<T>(path: string, init: { body?: unknown; token?: string; method?: string } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiBase()}/api/auth/${path}`, {
      method: init.method ?? "POST",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new AuthFailure("network");
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = typeof data.error === "string" && KNOWN.has(data.error) ? (data.error as AuthError) : "network";
    throw new AuthFailure(res.status === 401 && code === "network" ? "invalid_credentials" : code);
  }
  return data as T;
}

export const signUp = (body: { loginId: string; password: string; email: string }) => call<AuthSession>("signup", { body });
export const logIn = (body: { loginId: string; password: string }) => call<AuthSession>("login", { body });
export const logOut = (token: string) => call<void>("logout", { token });
export const findLoginIds = (email: string) => call<{ loginIds: string[] }>("find-id", { body: { email } });
export const requestReset = (loginId: string) => call<{ ok: true }>("reset-request", { body: { loginId } });
export const resetPassword = (token: string, password: string) => call<{ ok: true }>("reset", { body: { token, password } });

/** 저장된 세션이 아직 살아 있는지. 살아 있으면 계정(아이디·코드), 서버가 401 이면 false, 연결이 안 되면 판단하지 않고 null */
export async function checkSession(token: string): Promise<{ loginId: string; code?: string } | false | null> {
  try {
    return await call<{ loginId: string; code?: string }>("me", { token, method: "GET" });
  } catch (e) {
    return (e as AuthFailure).code === "network" ? null : false;
  }
}
