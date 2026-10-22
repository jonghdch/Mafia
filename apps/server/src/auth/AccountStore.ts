import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import type { DatabaseSync as Db } from 'node:sqlite';

// ReplayStore 와 같은 이유로 런타임 require
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

// 사건 일지와 같은 SQLite 파일에 둔다 (사용자 2026-10-23 로그인·회원가입). 토큰은 SHA-256 만 저장한다
const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS accounts_email ON accounts (email);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions (account_id);
CREATE TABLE IF NOT EXISTS reset_tokens (
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
`;

export interface Account {
  id: number;
  loginId: string;
  email: string;
  passwordHash: string;
}

export interface AccountStore {
  /** 같은 아이디가 있으면 null */
  create(rec: { loginId: string; email: string; passwordHash: string; createdAt: number }): number | null;
  byLoginId(loginId: string): Account | null;
  loginIdsByEmail(email: string): string[];
  setPassword(accountId: number, passwordHash: string): void;
  addSession(tokenHash: string, accountId: number, expiresAt: number): void;
  /** 만료됐거나 없으면 null */
  session(tokenHash: string, now: number): { accountId: number; loginId: string } | null;
  deleteSession(tokenHash: string): void;
  deleteSessionsOf(accountId: number): void;
  addResetToken(tokenHash: string, accountId: number, expiresAt: number): void;
  /** 한 번만 쓸 수 있다: 찾으면 지우고 계정 번호를 돌려준다. 만료됐거나 없으면 null */
  takeResetToken(tokenHash: string, now: number): number | null;
}

interface AccountRow {
  id: number;
  login_id: string;
  email: string;
  password_hash: string;
}

export class SqliteAccountStore implements AccountStore {
  private readonly db: Db;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
  }

  create(rec: { loginId: string; email: string; passwordHash: string; createdAt: number }): number | null {
    try {
      const r = this.db
        .prepare('INSERT INTO accounts (login_id, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
        .run(rec.loginId, rec.email, rec.passwordHash, rec.createdAt);
      return Number(r.lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/.test(String((e as Error).message))) return null;
      throw e;
    }
  }

  byLoginId(loginId: string): Account | null {
    const r = this.db.prepare('SELECT id, login_id, email, password_hash FROM accounts WHERE login_id = ?').get(loginId) as unknown as
      | AccountRow
      | undefined;
    return r ? { id: r.id, loginId: r.login_id, email: r.email, passwordHash: r.password_hash } : null;
  }

  loginIdsByEmail(email: string): string[] {
    const rows = this.db.prepare('SELECT login_id FROM accounts WHERE email = ? ORDER BY id').all(email) as unknown as { login_id: string }[];
    return rows.map((r) => r.login_id);
  }

  setPassword(accountId: number, passwordHash: string): void {
    this.db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(passwordHash, accountId);
  }

  addSession(tokenHash: string, accountId: number, expiresAt: number): void {
    this.db.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, accountId, expiresAt);
  }

  session(tokenHash: string, now: number): { accountId: number; loginId: string } | null {
    const r = this.db
      .prepare('SELECT s.account_id, s.expires_at, a.login_id FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ?')
      .get(tokenHash) as unknown as { account_id: number; expires_at: number; login_id: string } | undefined;
    if (!r) return null;
    if (r.expires_at <= now) {
      this.deleteSession(tokenHash);
      return null;
    }
    return { accountId: r.account_id, loginId: r.login_id };
  }

  deleteSession(tokenHash: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteSessionsOf(accountId: number): void {
    this.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
  }

  addResetToken(tokenHash: string, accountId: number, expiresAt: number): void {
    this.db.prepare('INSERT INTO reset_tokens (token_hash, account_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, accountId, expiresAt);
  }

  takeResetToken(tokenHash: string, now: number): number | null {
    const r = this.db.prepare('SELECT account_id, expires_at FROM reset_tokens WHERE token_hash = ?').get(tokenHash) as unknown as
      | { account_id: number; expires_at: number }
      | undefined;
    if (!r) return null;
    this.db.prepare('DELETE FROM reset_tokens WHERE token_hash = ?').run(tokenHash);
    return r.expires_at > now ? r.account_id : null;
  }
}

export const createMemoryAccountStore = (): AccountStore => new SqliteAccountStore(':memory:');

/** 사건 일지와 같은 파일 (`REPLAY_DB`, 없으면 data/replays.sqlite). */
export const createAccountStore = (): AccountStore => new SqliteAccountStore(process.env.REPLAY_DB || 'data/replays.sqlite');

let current: AccountStore | undefined;

export function getAccountStore(): AccountStore {
  current ??= createAccountStore();
  return current;
}
export function setAccountStore(store: AccountStore | undefined): void {
  current = store;
}
