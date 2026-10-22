import { Client, type Room } from "@colyseus/sdk";
import type { GameMode, SpecialRoles } from "@mafia/engine";
import { bufferMessages } from "./earlyMessages";

/** 서버와 주고받는 값의 모양. 서버의 protocol.ts 와 맞춘다. */
export type Visibility = "public" | "private";
export type RoomStatus = "waiting" | "full" | "playing";

export interface RoomListing {
  code: string;
  name: string;
  visibility: Visibility;
  mode: GameMode | "mystery";
  /** 방 종류. 예전 서버는 안 줄 수 있다 */
  kind?: "mafia" | "mystery";
  /** 머더 미스터리 이야기 제목 */
  story?: string;
  theme: string;
  players: number;
  capacity: number;
  status: RoomStatus;
  /** 관전 중인 사람 수 */
  spectators: number;
  /** 관전 자리 수. 예전 서버는 안 줄 수 있다 (그때는 SPECTATOR_MAX_FALLBACK) */
  spectatorMax?: number;
  /** 방장 닉네임. 예전 서버는 안 줄 수 있다 */
  host?: string;
}

export interface RoomInfo {
  roomId: string;
  visibility: Visibility;
  status: RoomStatus;
  players: number;
  capacity: number;
  /** 관전 중인 사람 수·관전 자리 수. 예전 서버는 안 줄 수 있다 */
  spectators?: number;
  spectatorMax?: number;
}

/** 서버가 관전 자리 수를 안 줄 때 쓰는 값. 서버 config.ts 의 limits.spectatorMax 와 같다 (사용자 2026-10-21 "2개 고정") */
export const SPECTATOR_MAX_FALLBACK = 2;

/** 관전 자리가 다 찼는지. 모르는 값은 남은 것으로 본다 (최종 판단은 서버가 spectators_full 로 한다) */
export function spectatorsFull(r: { spectators?: number; spectatorMax?: number }): boolean {
  return (r.spectators ?? 0) >= (r.spectatorMax ?? SPECTATOR_MAX_FALLBACK);
}

/** 머더 미스터리 방 (사용자 2026-10-20: 방장이 대결 방식·난이도를 고른다) */
export interface MysterySettings {
  kind: "mystery";
  name: string;
  visibility: Visibility;
  password?: string;
  scenarioId: string;
  match: "team" | "solo";
  difficulty: "normal" | "hard";
  capacity: number;
  /** 머피아: 범인 쪽이 단서 숨기기 대신 살인을 고를 수 있다. 켜면 6명부터 */
  murder: boolean;
}

export interface RoomSettings {
  kind?: "mafia";
  name: string;
  visibility: Visibility;
  password?: string;
  mode: GameMode;
  theme: string;
  capacity: number;
  /** 방 설정: 밤·낮 길이(초) */
  nightSec: number;
  daySec: number;
  /** 방장이 정한 직업 구성. 없으면 인원표 */
  roles?: SpecialRoles;
}

export interface NetProfile {
  id: string;
  nickname: string;
  photo: string | null;
}

export const AUTH_ERRORS = ["room_full", "game_started", "wrong_password", "kicked", "invalid_profile", "spectators_full"] as const;
export type AuthErrorCode = (typeof AUTH_ERRORS)[number];
/** 입장·생성·조회가 실패하는 이유. 화면은 이 코드로 문구를 고른다. */
export type NetErrorCode = AuthErrorCode | "room_not_found" | "invalid_options" | "network";

export class NetError extends Error {
  readonly code: NetErrorCode;
  constructor(code: NetErrorCode) {
    super(code);
    this.name = "NetError";
    this.code = code;
  }
}

const SERVER_PORT = 2567;
const envUrl: string | undefined = import.meta.env.VITE_SERVER_URL || undefined;

function pageProtocol(): "http" | "https" {
  return typeof window !== "undefined" && window.location.protocol === "https:" ? "https" : "http";
}
function pageHost(): string {
  return typeof window !== "undefined" && window.location.hostname ? window.location.hostname : "localhost";
}

/** WebSocket 서버 주소. 기본은 페이지와 같은 호스트의 2567 포트. */
export function wsEndpoint(): string {
  if (envUrl) return envUrl.replace(/^http/, "ws");
  return `${pageProtocol() === "https" ? "wss" : "ws"}://${pageHost()}:${SERVER_PORT}`;
}

/** HTTP API 기준 주소. 개발 중에는 Vite 프록시를 타도록 비워 둔다. */
export function apiBase(): string {
  if (envUrl) return envUrl.replace(/^ws/, "http").replace(/\/$/, "");
  if (import.meta.env.DEV) return "";
  return `${pageProtocol()}://${pageHost()}:${SERVER_PORT}`;
}

let client: Client | null = null;
function sdk(): Client {
  client ??= new Client(wsEndpoint());
  return client;
}

export async function listRooms(signal?: AbortSignal): Promise<RoomListing[]> {
  let res: Response;
  try {
    res = await fetch(`${apiBase()}/api/rooms`, { signal });
  } catch (e) {
    if ((e as { name?: string }).name === "AbortError") throw e;
    throw new NetError("network");
  }
  if (!res.ok) throw new NetError("network");
  return (await res.json()) as RoomListing[];
}

/** 없는 방이면 null. */
export async function findRoom(code: string): Promise<RoomInfo | null> {
  let res: Response;
  try {
    res = await fetch(`${apiBase()}/api/rooms/${encodeURIComponent(code.toUpperCase())}`);
  } catch {
    throw new NetError("network");
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new NetError("network");
  return (await res.json()) as RoomInfo;
}

/** SDK 가 던지는 오류에서 서버가 보낸 안정적인 코드(메시지)를 꺼낸다. */
export function toNetError(e: unknown): NetError {
  if (e instanceof NetError) return e;
  const msg = String((e as { message?: unknown } | null)?.message ?? "");
  if ((AUTH_ERRORS as readonly string[]).includes(msg)) return new NetError(msg as AuthErrorCode);
  if (msg === "invalid_options") return new NetError("invalid_options");
  if (/not found|invalid roomId|room_not_found/i.test(msg)) return new NetError("room_not_found");
  return new NetError("network");
}

function profileOptions(p: NetProfile) {
  return { profileId: p.id, nickname: p.nickname, photo: p.photo };
}

/** 첫 상태가 오기 전에는 방 코드가 비어 있다. */
export function waitForState(room: Room): Promise<void> {
  const s = room.state as { code?: string } | undefined;
  if (s?.code) return Promise.resolve();
  return new Promise((resolve) => room.onStateChange.once(() => resolve()));
}

export async function createRoom(settings: RoomSettings | MysterySettings, profile: NetProfile): Promise<Room> {
  try {
    const room = await sdk().create("mafia", { ...settings, ...profileOptions(profile) });
    bufferMessages(room); // 첫 상태를 기다리는 동안 오는 메시지를 놓치지 않는다
    await waitForState(room);
    return room;
  } catch (e) {
    throw toNetError(e);
  }
}

export async function joinByCode(
  code: string,
  profile: NetProfile,
  extra: { password?: string; inviteToken?: string; spectate?: boolean } = {},
): Promise<Room> {
  const info = await findRoom(code);
  if (!info) throw new NetError("room_not_found");
  try {
    const room = await sdk().joinById(info.roomId, { ...profileOptions(profile), ...extra });
    bufferMessages(room); // 첫 상태를 기다리는 동안 오는 메시지를 놓치지 않는다
    await waitForState(room);
    return room;
  } catch (e) {
    throw toNetError(e);
  }
}

const tokenKey = (code: string) => `mafia.reconnect.${code.toUpperCase()}`;

export function saveToken(code: string, token: string) {
  try {
    window.sessionStorage.setItem(tokenKey(code), token);
  } catch {
    /* 저장소를 못 쓰면 새로고침 뒤 자동 재접속만 못 한다 */
  }
}
export function loadToken(code: string): string | null {
  try {
    return window.sessionStorage.getItem(tokenKey(code));
  } catch {
    return null;
  }
}
export function clearToken(code: string) {
  try {
    window.sessionStorage.removeItem(tokenKey(code));
  } catch {
    /* 무시 */
  }
}

/** 저장해 둔 토큰으로 같은 자리에 다시 들어간다. 토큰이 없거나 만료됐으면 null. */
export async function reconnect(code: string): Promise<Room | null> {
  const token = loadToken(code);
  if (!token) return null;
  try {
    const room = await sdk().reconnect(token);
    bufferMessages(room); // 첫 상태를 기다리는 동안 오는 메시지를 놓치지 않는다
    await waitForState(room);
    return room;
  } catch {
    clearToken(code);
    return null;
  }
}
