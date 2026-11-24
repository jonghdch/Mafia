import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SqliteAccountStore, createMemoryAccountStore, type AccountStore } from '../src/auth/AccountStore.js';
import { AUTH, maskLoginId, registerAuthRoutes, type AuthOptions } from '../src/auth/routes.js';

let srv: Server | undefined;
afterEach(() => {
  srv?.close();
  srv = undefined;
  vi.restoreAllMocks();
});

async function serve(opts: AuthOptions = {}, store: AccountStore = createMemoryAccountStore()) {
  const app = express();
  registerAuthRoutes(app, () => store, opts);
  srv = await new Promise<Server>((r) => {
    const x = app.listen(0, '127.0.0.1', () => r(x));
  });
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown, token?: string) =>
    fetch(`${url}/api/auth/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  const me = (token: string) => fetch(`${url}/api/auth/me`, { headers: { authorization: `Bearer ${token}` } });
  return { url, post, me, store };
}

const USER = { loginId: 'minji_01', password: 'correct-horse', email: 'Minji@Example.com' };

describe('auth: sign-up', () => {
  it('creates an account, returns a session token and rejects a duplicate ID', async () => {
    const { post, me } = await serve();
    const res = await post('signup', USER);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { token: string; loginId: string; code: string };
    expect(body.loginId).toBe('minji_01');
    expect(body.token.length).toBeGreaterThan(30);
    // 카드에 찍을 계정 코드 (사용자 2026-10-28 "계정에 묶어야지")
    expect(body.code).toMatch(/^[A-Z0-9]{14}$/);
    expect(await (await me(body.token)).json()).toEqual({ loginId: 'minji_01', code: body.code });

    const dup = await post('signup', { ...USER, email: 'other@example.com' });
    expect(dup.status).toBe(409);
    expect(await dup.json()).toEqual({ error: 'login_id_taken' });
  });

  it.each([
    ['short ID', { ...USER, loginId: 'abc' }],
    ['long ID', { ...USER, loginId: 'a'.repeat(21) }],
    ['uppercase ID', { ...USER, loginId: 'Minji01' }],
    ['symbol ID', { ...USER, loginId: 'min-ji' }],
    ['short password', { ...USER, password: '1234567' }],
    ['long password', { ...USER, password: 'x'.repeat(65) }],
    ['bad email', { ...USER, email: 'not-an-email' }],
    ['long email', { ...USER, email: `${'a'.repeat(250)}@b.co` }],
    ['missing fields', {}],
  ])('rejects %s with 400', async (_name, body) => {
    const { post } = await serve();
    expect((await post('signup', body)).status).toBe(400);
  });

  it('stores only a salted scrypt hash, not the password', async () => {
    const { post, store } = await serve();
    await post('signup', USER);
    const a = store.byLoginId('minji_01')!;
    expect(a.passwordHash).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]+$/);
    expect(a.passwordHash).not.toContain(USER.password);
    expect(a.email).toBe('minji@example.com');
  });

  it('rejects a body over the size limit', async () => {
    const { post } = await serve();
    expect((await post('signup', { ...USER, pad: 'x'.repeat(5000) })).status).toBe(413);
  });
});

// 계정 코드 (사용자 2026-10-28 "계정에 묶어야지"): 계정마다 무작위 14자, 로그인할 때마다 같은 값
describe('auth: account code', () => {
  it('login gives back the same code as sign-up; two accounts get different codes', async () => {
    const { post } = await serve();
    const a = (await (await post('signup', USER)).json()) as { code: string };
    const b = (await (await post('signup', { ...USER, loginId: 'haneul_02' })).json()) as { code: string };
    expect(a.code).not.toBe(b.code);
    const again = (await (await post('login', { loginId: USER.loginId, password: USER.password })).json()) as { code: string };
    expect(again.code).toBe(a.code);
  });

  it('an account file from before codes gets a code for every account and keeps everything else', () => {
    const dir = mkdtempSync(joinPath(tmpdir(), 'acct-'));
    try {
      const file = joinPath(dir, 'old.sqlite');
      const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
      const old = new DatabaseSync(file);
      old.exec(`CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, login_id TEXT NOT NULL UNIQUE, email TEXT NOT NULL, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
        INSERT INTO accounts (login_id, email, password_hash, created_at) VALUES ('old_one', 'a@x.io', 'h1', 1), ('old_two', 'b@x.io', 'h2', 2);`);
      old.close();
      const store = new SqliteAccountStore(file);
      const one = store.byLoginId('old_one')!;
      const two = store.byLoginId('old_two')!;
      expect(one).toMatchObject({ id: 1, loginId: 'old_one', email: 'a@x.io', passwordHash: 'h1' });
      expect(one.code).toMatch(/^[A-Z0-9]{14}$/);
      expect(two.code).toMatch(/^[A-Z0-9]{14}$/);
      expect(one.code).not.toBe(two.code);
      // 다시 열어도 코드는 그대로
      expect(new SqliteAccountStore(file).byLoginId('old_one')!.code).toBe(one.code);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('auth: login and session', () => {
  it('logs in with the right password; wrong password and unknown ID get the same answer', async () => {
    const { post, me } = await serve();
    await post('signup', USER);
    const ok = await post('login', { loginId: USER.loginId, password: USER.password });
    expect(ok.status).toBe(200);
    const { token } = (await ok.json()) as { token: string };
    expect((await me(token)).status).toBe(200);

    const wrong = await post('login', { loginId: USER.loginId, password: 'wrong-password' });
    const unknown = await post('login', { loginId: 'nobody_here', password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it('logout deletes the session; a bad token is 401', async () => {
    const { url, post, me } = await serve();
    const { token } = (await (await post('signup', USER)).json()) as { token: string };
    expect((await me('nope')).status).toBe(401);
    expect((await fetch(`${url}/api/auth/me`)).status).toBe(401);
    expect((await post('logout', {}, token)).status).toBe(204);
    expect((await me(token)).status).toBe(401);
  });

  it('stores only the SHA-256 of the session token', async () => {
    const { post, store } = await serve();
    const { token } = (await (await post('signup', USER)).json()) as { token: string };
    expect(store.session(token, Date.now())).toBeNull();
  });

  it('expires a session after 30 days', async () => {
    let t = 1_000_000;
    const { post, me } = await serve({ now: () => t });
    const { token } = (await (await post('signup', USER)).json()) as { token: string };
    t += AUTH.sessionMs - 1;
    expect((await me(token)).status).toBe(200);
    t += 1;
    expect((await me(token)).status).toBe(401);
  });

  it('rate-limits login per IP with 429', async () => {
    const { post } = await serve({ ratePerMinute: 3 });
    for (let i = 0; i < 3; i++) expect((await post('login', { loginId: 'nobody_here', password: 'x' })).status).toBe(401);
    expect((await post('login', { loginId: 'nobody_here', password: 'x' })).status).toBe(429);
  });
});

describe('auth: find ID', () => {
  it('masks all but the first 2 and last 1 characters', () => {
    expect(maskLoginId('minji_01')).toBe('mi*****1');
    expect(maskLoginId('abcd')).toBe('ab*d');
  });

  it('lists masked IDs for the sign-up email (case-insensitive), empty when none', async () => {
    const { post } = await serve();
    await post('signup', USER);
    await post('signup', { ...USER, loginId: 'minji_two' });
    const res = await post('find-id', { email: ' minji@example.COM ' });
    expect(await res.json()).toEqual({ loginIds: ['mi*****1', 'mi******o'] });
    expect(await (await post('find-id', { email: 'none@example.com' })).json()).toEqual({ loginIds: [] });
    expect((await post('find-id', { email: 'bad' })).status).toBe(400);
  });

  it('rate-limits find-id', async () => {
    const { post } = await serve({ ratePerMinute: 2 });
    await post('find-id', { email: 'a@b.co' });
    await post('find-id', { email: 'a@b.co' });
    expect((await post('find-id', { email: 'a@b.co' })).status).toBe(429);
  });
});

describe('auth: password reset', () => {
  async function setup(opts: AuthOptions = {}) {
    const links: string[] = [];
    const s = await serve({ ...opts, sendResetLink: (_id, path) => links.push(path) });
    const { token } = (await (await s.post('signup', USER)).json()) as { token: string };
    return { ...s, links, session: token };
  }
  const tokenOf = (path: string) => new URLSearchParams(path.split('?')[1]).get('token')!;

  it('gives the same response whether or not the ID exists, and never returns the token', async () => {
    const { post, links } = await setup();
    const a = await post('reset-request', { loginId: USER.loginId });
    const b = await post('reset-request', { loginId: 'nobody_here' });
    const textA = await a.text();
    expect(textA).toBe(await b.text());
    expect(links).toHaveLength(1);
    expect(links[0]).toMatch(/^\/reset\?token=[A-Za-z0-9_-]{43}$/);
    expect(textA).not.toContain(tokenOf(links[0]!));
  });

  it('prints the link to the server console by default (only there)', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { post } = await serve();
    await post('signup', USER);
    const res = await post('reset-request', { loginId: USER.loginId });
    expect(await res.json()).toEqual({ ok: true });
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/\/reset\?token=/));
  });

  it('resets once: new password works, old one and all sessions stop working, the token cannot be reused', async () => {
    const { post, me, links, session } = await setup();
    await post('reset-request', { loginId: USER.loginId });
    const token = tokenOf(links[0]!);
    expect((await post('reset', { token, password: 'short' })).status).toBe(400);
    expect((await post('reset', { token, password: 'brand-new-pass' })).status).toBe(200);
    expect((await me(session)).status).toBe(401);
    expect((await post('login', { loginId: USER.loginId, password: USER.password })).status).toBe(401);
    expect((await post('login', { loginId: USER.loginId, password: 'brand-new-pass' })).status).toBe(200);
    const again = await post('reset', { token, password: 'another-pass-1' });
    expect(again.status).toBe(400);
    expect(await again.json()).toEqual({ error: 'invalid_token' });
  });

  it('expires the token after 30 minutes and stores only its hash', async () => {
    let t = 5_000_000;
    const { post, links, store } = await setup({ now: () => t });
    await post('reset-request', { loginId: USER.loginId });
    const token = tokenOf(links[0]!);
    expect(store.takeResetToken(token, t)).toBeNull(); // 원문으로는 못 찾는다
    t += AUTH.resetMs;
    expect((await post('reset', { token, password: 'brand-new-pass' })).status).toBe(400);
  });

  it('rate-limits reset requests', async () => {
    const { post } = await setup({ ratePerMinute: 2 });
    await post('reset-request', { loginId: 'x_user' });
    await post('reset-request', { loginId: 'x_user' });
    expect((await post('reset-request', { loginId: 'x_user' })).status).toBe(429);
  });
});
