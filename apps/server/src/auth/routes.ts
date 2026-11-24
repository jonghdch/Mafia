import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';
import type { Request, Response } from 'express';
import { getAccountStore, type AccountStore } from './AccountStore.js';

// 로그인·회원가입·아이디/비밀번호 찾기 (사용자 2026-10-23 "회원가입 외에 다른 로그인 수단은 없게 해")

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export const AUTH = {
  loginIdRe: /^[a-z0-9_]{4,20}$/,
  passwordMin: 8,
  passwordMax: 64,
  emailMax: 254,
  sessionMs: 30 * 24 * 60 * 60 * 1000,
  resetMs: 30 * 60 * 1000,
  /** 분당 한 IP 가 로그인·아이디 찾기·재설정 요청을 각각 몇 번까지 */
  ratePerMinute: 10,
} as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const validLoginId = (v: unknown): v is string => typeof v === 'string' && AUTH.loginIdRe.test(v);
export const validPassword = (v: unknown): v is string =>
  typeof v === 'string' && v.length >= AUTH.passwordMin && v.length <= AUTH.passwordMax;
export const cleanEmail = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return e.length <= AUTH.emailMax && EMAIL_RE.test(e) ? e : null;
};

/** 앞 2자와 끝 1자만 남기고 가린다 (아이디는 4자 이상이라 늘 한 자 이상 가려진다) */
export const maskLoginId = (id: string) => id.slice(0, 2) + '*'.repeat(Math.max(1, id.length - 3)) + id.slice(-1);

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, saltHex, keyHex] = stored.split('$');
  if (kind !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scryptAsync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// 없는 아이디로 로그인해도 비밀번호를 한 번 계산해서 응답 시간으로 아이디가 있는지 드러나지 않게
let dummyHash: Promise<string> | undefined;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

/** 프로세스 안에서만 세는 IP 별 분당 횟수 제한. 등록할 때마다 새로 만든다 (테스트끼리 섞이지 않게) */
function rateLimiter(perMinute: number, now: () => number) {
  const hits = new Map<string, { start: number; n: number }>();
  return (key: string): boolean => {
    const t = now();
    const h = hits.get(key);
    if (!h || t - h.start >= 60_000) {
      if (hits.size > 10_000) hits.clear();
      hits.set(key, { start: t, n: 1 });
      return true;
    }
    h.n += 1;
    return h.n <= perMinute;
  };
}

function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  if (typeof h !== 'string' || !h.startsWith('Bearer ')) return null;
  const t = h.slice(7).trim();
  return t.length > 0 && t.length <= 128 ? t : null;
}

export interface AuthOptions {
  now?: () => number;
  ratePerMinute?: number;
  /** 메일 서비스가 생기기 전까지 재설정 링크는 서버 콘솔에만 찍는다 */
  sendResetLink?: (loginId: string, path: string) => void;
}

const logResetLink = (_loginId: string, path: string) => {
  // 개발용: 메일 서비스가 없어서 링크를 콘솔에만 남긴다. 응답에는 절대 넣지 않는다
  console.log(`auth: 비밀번호 재설정 링크 (메일 서비스 전 임시) ${path}`);
};

/** 로그인 토큰이 살아 있는 세션이면 그 계정(코드 포함). 초대 알림 연결(PresenceRoom)·방 입장이 계정 코드를 알 때 쓴다 (2026-10-28) */
export function accountForToken(token: string, store: AccountStore = getAccountStore()): { accountId: number; loginId: string; code: string } | null {
  return store.session(sha256(token), Date.now());
}

export function registerAuthRoutes(app: express.Application, store: () => AccountStore = getAccountStore, opts: AuthOptions = {}) {
  const now = opts.now ?? Date.now;
  const per = opts.ratePerMinute ?? AUTH.ratePerMinute;
  const limited = {
    login: rateLimiter(per, now),
    findId: rateLimiter(per, now),
    reset: rateLimiter(per, now),
  };
  const sendResetLink = opts.sendResetLink ?? logResetLink;
  const json = express.json({ limit: '4kb' });

  const tooMany = (kind: keyof typeof limited, req: Request, res: Response) => {
    if (limited[kind](req.ip ?? 'unknown')) return false;
    res.status(429).json({ error: 'too_many_requests' });
    return true;
  };
  const body = (req: Request) => (req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {});

  const startSession = (accountId: number) => {
    const token = newToken();
    store().addSession(sha256(token), accountId, now() + AUTH.sessionMs);
    return token;
  };

  const handle = (fn: (req: Request, res: Response) => Promise<void> | void) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (e) {
      // 요청 본문(비밀번호·이메일)은 남기지 않는다
      console.error('auth: request failed', (e as Error).message);
      if (!res.headersSent) res.status(500).json({ error: 'server_error' });
    }
  };

  app.post('/api/auth/signup', json, handle(async (req, res) => {
    const b = body(req);
    const email = cleanEmail(b.email);
    if (!validLoginId(b.loginId) || !validPassword(b.password) || !email) {
      res.status(400).json({ error: 'bad_request' });
      return;
    }
    // 약관 동의는 화면에만 있다 (사용자 "ui만 넣어두고 나중에") — 받지도 확인하지도 않는다
    const passwordHash = await hashPassword(b.password);
    const id = store().create({ loginId: b.loginId, email, passwordHash, createdAt: now() });
    if (id === null) {
      res.status(409).json({ error: 'login_id_taken' });
      return;
    }
    // 카드에 찍을 계정 코드도 같이 준다 (사용자 2026-10-28 "계정에 묶어야지")
    res.status(201).json({ token: startSession(id), loginId: b.loginId, code: store().byLoginId(b.loginId)?.code ?? '' });
  }));

  app.post('/api/auth/login', json, handle(async (req, res) => {
    if (tooMany('login', req, res)) return;
    const b = body(req);
    const password = typeof b.password === 'string' && b.password.length <= AUTH.passwordMax ? b.password : null;
    const account = validLoginId(b.loginId) ? store().byLoginId(b.loginId) : null;
    if (!account || password === null) {
      dummyHash ??= hashPassword('not-a-real-password');
      await verifyPassword(password ?? '', await dummyHash);
      res.status(401).json({ error: 'invalid_credentials' });
      return;
    }
    if (!(await verifyPassword(password, account.passwordHash))) {
      res.status(401).json({ error: 'invalid_credentials' });
      return;
    }
    res.json({ token: startSession(account.id), loginId: account.loginId, code: account.code });
  }));

  app.post('/api/auth/logout', handle((req, res) => {
    const t = bearer(req);
    if (t) store().deleteSession(sha256(t));
    res.status(204).end();
  }));

  app.get('/api/auth/me', handle((req, res) => {
    const t = bearer(req);
    const s = t ? store().session(sha256(t), now()) : null;
    if (!s) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    res.json({ loginId: s.loginId, code: s.code });
  }));

  app.post('/api/auth/find-id', json, handle((req, res) => {
    if (tooMany('findId', req, res)) return;
    const email = cleanEmail(body(req).email);
    if (!email) {
      res.status(400).json({ error: 'bad_request' });
      return;
    }
    // 사용자 결정: 가입한 이메일로 아이디를 찾는다. 아이디는 가려서 보여 준다 (Claude 판단: 앞 2·끝 1자)
    res.json({ loginIds: store().loginIdsByEmail(email).map(maskLoginId) });
  }));

  app.post('/api/auth/reset-request', json, handle((req, res) => {
    if (tooMany('reset', req, res)) return;
    const loginId = body(req).loginId;
    if (typeof loginId !== 'string' || loginId.length > 64) {
      res.status(400).json({ error: 'bad_request' });
      return;
    }
    const account = validLoginId(loginId) ? store().byLoginId(loginId) : null;
    if (account) {
      const token = newToken();
      store().addResetToken(sha256(token), account.id, now() + AUTH.resetMs);
      sendResetLink(account.loginId, `/reset?token=${token}`);
    }
    // 아이디가 있든 없든 같은 응답 (가입 여부를 드러내지 않는다)
    res.json({ ok: true });
  }));

  app.post('/api/auth/reset', json, handle(async (req, res) => {
    const b = body(req);
    const token = typeof b.token === 'string' && b.token.length > 0 && b.token.length <= 128 ? b.token : null;
    if (!token || !validPassword(b.password)) {
      res.status(400).json({ error: 'bad_request' });
      return;
    }
    const accountId = store().takeResetToken(sha256(token), now());
    if (accountId === null) {
      res.status(400).json({ error: 'invalid_token' });
      return;
    }
    store().setPassword(accountId, await hashPassword(b.password));
    store().deleteSessionsOf(accountId);
    res.json({ ok: true });
  }));
}
