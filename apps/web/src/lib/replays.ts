import type { GameMode, GameResult, Role } from "@mafia/engine";
import { apiBase } from "./net";

/** 서버 사건 일지 API 의 모양. 서버의 replay/types.ts 와 맞춘다. */
export type MyOutcome = "win" | "loss" | "draw";

export interface ReplaySummary {
  id: number;
  endedAt: number;
  mode: GameMode;
  visibility: "public" | "private";
  theme: string;
  players: number;
  days: number;
  result: GameResult;
  myRole: Role;
  myOutcome: MyOutcome;
}

export interface ReplayPlayer {
  id: string;
  name: string;
  isAI: boolean;
  role: Role;
  diedDay: number | null;
  death: "executed" | "killed" | null;
}

export type ReplayLogEntry =
  | { kind: "phase"; day: number; phase: string }
  | { kind: "night"; day: number; mafia: string | null; doctor: string | null; police: string | null; killed: string | null }
  | { kind: "chat"; day: number; from: string; text: string }
  | { kind: "mafia"; day: number; from: string; text: string }
  | { kind: "dead"; day: number; from: string; text: string }
  /** 클래식은 `nominee` 가 있고 executed 는 null (처형은 final_vote 에). 옛 기록과 베이직엔 nominee 가 없다 */
  | { kind: "vote"; day: number; votes: Record<string, string | null>; executed: string | null; nominee?: string | null }
  /** 클래식 찬반 투표. votes 는 누른 사람만 (voterId -> 찬성 여부) */
  | { kind: "final_vote"; day: number; nominee: string; votes: Record<string, boolean>; approve: number; reject: number; executed: string | null }
  | { kind: "end"; day: number; result: GameResult };

export interface Replay {
  id: number;
  endedAt: number;
  mode: GameMode;
  visibility: "public" | "private";
  theme: string;
  result: GameResult;
  days: number;
  players: ReplayPlayer[];
  log: ReplayLogEntry[];
  me: string;
  myOutcome: MyOutcome;
}

export const REPLAY_PAGE_SIZE = 20;

async function get(path: string, signal?: AbortSignal): Promise<Response> {
  try {
    return await fetch(`${apiBase()}${path}`, { signal });
  } catch (e) {
    if ((e as { name?: string }).name === "AbortError") throw e;
    throw new Error("network");
  }
}

export async function fetchReplays(
  profileId: string,
  opts: { outcome?: "win" | "loss"; kind?: "mafia" | "story"; before?: number } = {},
  signal?: AbortSignal,
): Promise<{ items: ReplaySummary[]; more: boolean }> {
  const q = new URLSearchParams({ profile: profileId, limit: String(REPLAY_PAGE_SIZE) });
  if (opts.outcome) q.set("outcome", opts.outcome);
  if (opts.kind) q.set("kind", opts.kind);
  if (opts.before !== undefined) q.set("before", String(opts.before));
  const res = await get(`/api/replays?${q}`, signal);
  if (!res.ok) throw new Error("network");
  return (await res.json()) as { items: ReplaySummary[]; more: boolean };
}

/** 없는 사건이거나 내가 참여하지 않은 사건이면 null. */
export async function fetchReplay(id: number, profileId: string, signal?: AbortSignal): Promise<Replay | null> {
  const res = await get(`/api/replays/${id}?${new URLSearchParams({ profile: profileId })}`, signal);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("network");
  return (await res.json()) as Replay;
}

// 사건 번호 = 모드 글자 + (특수 규칙 글자) - 4자리 번호 + 공개 O / 비공개 L (사용자 2026-10-19)
const MODE_LETTER: Record<string, string> = { basic: "B", classic: "C", story: "S" };
/** 특수 규칙은 v3. 없으면 글자를 빼고, 있으면 암전 D · 침묵 Q */
const RULE_LETTER: Record<string, string> = { blackout: "D", silence: "Q" };

export function caseNo(r: { id: number; mode: string; visibility: string; rule?: string | null }): string {
  const mode = MODE_LETTER[r.mode] ?? r.mode.charAt(0).toUpperCase();
  const rule = r.rule ? (RULE_LETTER[r.rule] ?? "") : "";
  return `${mode}${rule}-${String(r.id).padStart(4, "0")}${r.visibility === "private" ? "L" : "O"}`;
}

const two = (n: number) => String(n).padStart(2, "0");
export function shortDate(ms: number): string {
  const d = new Date(ms);
  // 연도도 넣는다 (사용자 2026-10-20)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}
export function longDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours()}시 ${d.getMinutes()}분`;
}

export const teamResultLabel = (r: GameResult) => (r === "mafia" ? "마피아 승" : r === "citizens" ? "시민 승" : "무승부");
export const OUTCOME_LABEL: Record<MyOutcome, string> = { win: "승리", loss: "패배", draw: "무승부" };

/** "시민 승 · 승리". 무승부는 한 번만. */
export const resultLine = (r: GameResult, o: MyOutcome) =>
  r === "draw" ? "무승부" : `${teamResultLabel(r)} · ${OUTCOME_LABEL[o]}`;
