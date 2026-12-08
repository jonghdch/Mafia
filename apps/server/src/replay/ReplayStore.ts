import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import type { DatabaseSync as Db } from 'node:sqlite';
import type { GameMode, GameResult, Role } from '@mafia/engine';
import type {
  ListOptions,
  NewReplay,
  Outcome3,
  Replay,
  ReplayLogEntry,
  ReplayPlayer,
  ReplayStore,
  ReplaySummary,
  NewSavedGame,
  SavedGame,
  SavedGameSummary,
  SavedSeat,
  SaveOwner,
} from './types.js';

export * from './types.js';

// vitest(vite-node) 는 `node:sqlite` 를 정적 import 로 못 찾아서 런타임에는 require 로 불러온다
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ended_at INTEGER,
  mode TEXT,
  visibility TEXT,
  theme TEXT,
  result TEXT,
  days INTEGER,
  players_json TEXT,
  log_json TEXT
);
CREATE TABLE IF NOT EXISTS participants (
  game_id INTEGER,
  profile_id TEXT,
  seat_id TEXT,
  role TEXT,
  outcome TEXT
);
CREATE INDEX IF NOT EXISTS participants_profile ON participants (profile_id, game_id);
CREATE TABLE IF NOT EXISTS saved_games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  saved_at INTEGER,
  scenario_id TEXT,
  story TEXT,
  talk_mode TEXT,
  phase TEXT,
  round INTEGER,
  seats_json TEXT,
  game_json TEXT
);
CREATE TABLE IF NOT EXISTS saved_members (
  save_id INTEGER,
  profile_id TEXT,
  account_code TEXT
);
CREATE INDEX IF NOT EXISTS saved_members_profile ON saved_members (profile_id, save_id);
`;

/** 저장한 판은 30일 지나면 지운다 (사용자 2026-12-08 추천대로 "ㄱㄱ") */
export const SAVED_TTL_MS = 30 * 24 * 60 * 60 * 1000;

interface SavedRow {
  id: number;
  saved_at: number;
  scenario_id: string;
  story: string;
  talk_mode: string;
  phase: string;
  round: number;
  seats_json: string;
  game_json?: string;
}

interface SummaryRow {
  id: number;
  ended_at: number;
  mode: string;
  visibility: string | null;
  theme: string;
  result: string;
  days: number;
  players_json: string;
  role: string;
  outcome: string;
  seat_id: string;
  log_json?: string;
}

/** `node:sqlite` 에 저장하는 사건 일지. 경로 `:memory:` 면 프로세스 안에서만 산다. */
export class SqliteReplayStore implements ReplayStore {
  private readonly db: Db;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
    // visibility 이전에 만든 파일에는 열이 없다
    const cols = this.db.prepare('PRAGMA table_info(games)').all() as unknown as { name: string }[];
    if (!cols.some((c) => c.name === 'visibility')) this.db.exec('ALTER TABLE games ADD COLUMN visibility TEXT');
    // 계정 코드 이전에 만든 파일에는 열이 없다
    const mcols = this.db.prepare('PRAGMA table_info(saved_members)').all() as unknown as { name: string }[];
    if (!mcols.some((c) => c.name === 'account_code')) this.db.exec('ALTER TABLE saved_members ADD COLUMN account_code TEXT');
    this.db.exec('CREATE INDEX IF NOT EXISTS saved_members_account ON saved_members (account_code, save_id)');
  }

  save(rec: NewReplay): number {
    this.db.exec('BEGIN');
    try {
      const r = this.db
        .prepare('INSERT INTO games (ended_at, mode, visibility, theme, result, days, players_json, log_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(rec.endedAt, rec.mode, rec.visibility, rec.theme, rec.result, rec.days, JSON.stringify(rec.players), JSON.stringify(rec.log));
      const id = Number(r.lastInsertRowid);
      const ins = this.db.prepare('INSERT INTO participants (game_id, profile_id, seat_id, role, outcome) VALUES (?, ?, ?, ?, ?)');
      for (const p of rec.participants) ins.run(id, p.profileId, p.seatId, p.role, p.outcome);
      this.db.exec('COMMIT');
      return id;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  saveGame(rec: NewSavedGame): number {
    this.db.exec('BEGIN');
    try {
      const r = this.db
        .prepare('INSERT INTO saved_games (saved_at, scenario_id, story, talk_mode, phase, round, seats_json, game_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(rec.savedAt, rec.scenarioId, rec.story, rec.talkMode, rec.phase, rec.round, JSON.stringify(rec.seats), JSON.stringify(rec.game));
      const id = Number(r.lastInsertRowid);
      const ins = this.db.prepare('INSERT INTO saved_members (save_id, profile_id, account_code) VALUES (?, ?, ?)');
      for (const s of rec.seats) if (s.profileId || s.accountCode) ins.run(id, s.profileId ?? '', s.accountCode ?? null);
      this.db.exec('COMMIT');
      return id;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /** 보관 기간이 지난 저장본을 지운다. 목록·불러오기 전과 주기 청소(cleanup.ts)에서 부른다 */
  pruneSaved(now = Date.now()): number {
    const cut = now - SAVED_TTL_MS;
    this.db.prepare('DELETE FROM saved_members WHERE save_id IN (SELECT id FROM saved_games WHERE saved_at < ?)').run(cut);
    return Number(this.db.prepare('DELETE FROM saved_games WHERE saved_at < ?').run(cut).changes);
  }

  listSaved(who: SaveOwner, now = Date.now()): SavedGameSummary[] {
    this.pruneSaved(now);
    const rows = this.db
      .prepare(
        `SELECT DISTINCT g.id, g.saved_at, g.scenario_id, g.story, g.talk_mode, g.phase, g.round, g.seats_json
         FROM saved_members m JOIN saved_games g ON g.id = m.save_id
         WHERE m.profile_id = ? OR (? IS NOT NULL AND m.account_code = ?) ORDER BY g.id DESC LIMIT 20`,
      )
      .all(who.profileId, who.accountCode ?? null, who.accountCode ?? null) as unknown as SavedRow[];
    return rows.map((r) => ({
      id: r.id,
      savedAt: r.saved_at,
      scenarioId: r.scenario_id,
      story: r.story,
      talkMode: r.talk_mode,
      phase: r.phase,
      round: r.round,
      players: (JSON.parse(r.seats_json) as SavedSeat[]).map((s) => ({ nickname: s.personaName || s.nickname, isAI: s.isAI })),
    }));
  }

  getSaved(id: number, who: SaveOwner, now = Date.now()): SavedGame | null {
    this.pruneSaved(now);
    const r = this.db
      .prepare(
        `SELECT g.* FROM saved_members m JOIN saved_games g ON g.id = m.save_id
         WHERE g.id = ? AND (m.profile_id = ? OR (? IS NOT NULL AND m.account_code = ?))`,
      )
      .get(id, who.profileId, who.accountCode ?? null, who.accountCode ?? null) as unknown as SavedRow | undefined;
    if (!r) return null;
    return {
      id: r.id,
      savedAt: r.saved_at,
      scenarioId: r.scenario_id,
      story: r.story,
      talkMode: r.talk_mode,
      phase: r.phase,
      round: r.round,
      seats: JSON.parse(r.seats_json) as SavedSeat[],
      game: JSON.parse(r.game_json ?? 'null'),
    };
  }

  deleteSaved(id: number): void {
    this.db.prepare('DELETE FROM saved_members WHERE save_id = ?').run(id);
    this.db.prepare('DELETE FROM saved_games WHERE id = ?').run(id);
  }

  list(profileId: string, opts: ListOptions): ReplaySummary[] {
    const where = ['p.profile_id = ?'];
    const args: (string | number)[] = [profileId];
    if (opts.outcome) {
      where.push('p.outcome = ?');
      args.push(opts.outcome);
    }
    if (opts.kind === 'mafia') where.push("g.mode IN ('basic', 'classic')");
    else if (opts.kind === 'story') where.push("g.mode NOT IN ('basic', 'classic')");
    if (opts.before !== undefined) {
      where.push('g.id < ?');
      args.push(opts.before);
    }
    args.push(opts.limit);
    const rows = this.db
      .prepare(
        `SELECT g.id, g.ended_at, g.mode, g.visibility, g.theme, g.result, g.days, g.players_json, p.role, p.outcome, p.seat_id
         FROM participants p JOIN games g ON g.id = p.game_id
         WHERE ${where.join(' AND ')} ORDER BY g.id DESC LIMIT ?`,
      )
      .all(...args) as unknown as SummaryRow[];
    return rows.map((r) => ({
      id: r.id,
      endedAt: r.ended_at,
      mode: r.mode as GameMode,
      visibility: r.visibility === 'private' ? 'private' : 'public',
      theme: r.theme,
      players: (JSON.parse(r.players_json) as unknown[]).length,
      days: r.days,
      result: r.result as GameResult,
      myRole: r.role as Role,
      myOutcome: r.outcome as Outcome3,
    }));
  }

  get(id: number, profileId: string): Replay | null {
    const r = this.db
      .prepare(
        `SELECT g.id, g.ended_at, g.mode, g.visibility, g.theme, g.result, g.days, g.players_json, g.log_json, p.role, p.outcome, p.seat_id
         FROM participants p JOIN games g ON g.id = p.game_id
         WHERE g.id = ? AND p.profile_id = ?`,
      )
      .get(id, profileId) as unknown as SummaryRow | undefined;
    if (!r) return null;
    return {
      id: r.id,
      endedAt: r.ended_at,
      mode: r.mode as GameMode,
      visibility: r.visibility === 'private' ? 'private' : 'public',
      theme: r.theme,
      result: r.result as GameResult,
      days: r.days,
      players: JSON.parse(r.players_json) as ReplayPlayer[],
      log: JSON.parse(r.log_json ?? '[]') as ReplayLogEntry[],
      me: r.seat_id,
      myOutcome: r.outcome as Outcome3,
    };
  }
}

export const createMemoryReplayStore = (): ReplayStore => new SqliteReplayStore(':memory:');

/** 경로는 프로세스 환경변수 `REPLAY_DB` 만 본다 (.env 는 읽지 않는다). */
export const createReplayStore = (): ReplayStore => new SqliteReplayStore(process.env.REPLAY_DB || 'data/replays.sqlite');

let current: ReplayStore | undefined;

/** 방이 쓰는 저장소. 정하지 않았으면 처음 쓸 때 파일 DB 를 연다. */
export function getReplayStore(): ReplayStore {
  current ??= createReplayStore();
  return current;
}
export function setReplayStore(store: ReplayStore | undefined): void {
  current = store;
}
