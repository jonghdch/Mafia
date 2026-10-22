import type { GameMode, GameResult, Role } from '@mafia/engine';

/** 한 판의 사건 기록 한 줄. 시간 순으로 쌓는다. */
export type ReplayLogEntry =
  | { kind: 'phase'; day: number; phase: string }
  | { kind: 'night'; day: number; mafia: string | null; doctor: string | null; police: string | null; killed: string | null }
  | { kind: 'chat'; day: number; from: string; text: string }
  | { kind: 'mafia'; day: number; from: string; text: string }
  | { kind: 'dead'; day: number; from: string; text: string }
  /** 베이직: executed = 처형자 (nominee 없음). 클래식: executed null + nominee = 지목된 사람 */
  | { kind: 'vote'; day: number; votes: Record<string, string | null>; executed: string | null; nominee?: string | null }
  /** 클래식 찬반 투표. votes = 누른 사람만 (voterId -> 찬성 여부), 안 누른 사람은 기권 */
  | { kind: 'final_vote'; day: number; nominee: string; votes: Record<string, boolean>; approve: number; reject: number; executed: string | null }
  | { kind: 'end'; day: number; result: GameResult };

export interface ReplayPlayer {
  id: string;
  name: string;
  isAI: boolean;
  role: Role;
  /** 죽은 날. 끝까지 산 사람은 null */
  diedDay: number | null;
  death: 'executed' | 'killed' | null;
}

export type Outcome3 = 'win' | 'loss' | 'draw';

/** 방 공개 여부. 사건 번호 끝 글자(O/L)가 된다 */
export type ReplayVisibility = 'public' | 'private';

/** 저장할 한 판. 참가자 중 사람만 profileId 와 함께 남는다 (AI 는 넣지 않는다). */
export interface NewReplay {
  endedAt: number;
  mode: GameMode;
  visibility: ReplayVisibility;
  theme: string;
  result: GameResult;
  days: number;
  /** 닉네임만. 사진은 저장하지 않는다 */
  players: ReplayPlayer[];
  log: ReplayLogEntry[];
  participants: { profileId: string; seatId: string; role: Role; outcome: Outcome3 }[];
}

export interface ReplaySummary {
  id: number;
  endedAt: number;
  mode: GameMode;
  visibility: ReplayVisibility;
  theme: string;
  players: number;
  days: number;
  result: GameResult;
  myRole: Role;
  myOutcome: Outcome3;
}

export interface Replay {
  id: number;
  endedAt: number;
  mode: GameMode;
  visibility: ReplayVisibility;
  theme: string;
  result: GameResult;
  days: number;
  players: ReplayPlayer[];
  log: ReplayLogEntry[];
  me: string;
  myOutcome: Outcome3;
}

export interface ListOptions {
  outcome?: 'win' | 'loss';
  /** 일반 = 마피아(베이직·클래식), 스토리 = 머더 미스터리 등 (사용자 2026-10-22) */
  kind?: 'mafia' | 'story';
  /** 이 번호보다 오래된 사건만 */
  before?: number;
  limit: number;
}

export interface ReplayStore {
  save(rec: NewReplay): number;
  list(profileId: string, opts: ListOptions): ReplaySummary[];
  /** 없는 사건과 참여하지 않은 사건은 구분하지 않고 null */
  get(id: number, profileId: string): Replay | null;
}
