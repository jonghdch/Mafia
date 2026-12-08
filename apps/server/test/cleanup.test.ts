import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAccountStore, setAccountStore } from '../src/auth/AccountStore.js';
import { SAVED_TTL_MS, createMemoryReplayStore, setReplayStore } from '../src/replay/ReplayStore.js';
import { CLEANUP_INTERVAL_MS, runCleanup, startCleanup } from '../src/cleanup.js';

const seat = { id: 'h1', nickname: '민지', photo: '', isAI: false, personaName: '', personaPhoto: '', aiName: '', aiPhoto: '', profileId: 'p1' };
const saved = { scenarioId: 'test-mansion', story: '저택', talkMode: 'text', phase: 'reading', round: 0, seats: [seat], game: {} };

afterEach(() => {
  setAccountStore(undefined);
  setReplayStore(undefined);
  vi.useRealTimers();
});

// 개인정보처리방침대로 만료된 정보는 1시간 안에 지운다 (리뷰 2026-12-08)
describe('expired data cleanup', () => {
  it('account store drops expired sessions and reset tokens only', () => {
    const s = createMemoryAccountStore();
    const id = s.create({ loginId: 'u1', email: 'u1@x.io', passwordHash: 'x', createdAt: 0 })!;
    s.addSession('old', id, 1_000);
    s.addSession('live', id, 3_000);
    s.addResetToken('old-r', id, 1_000);
    s.addResetToken('live-r', id, 3_000);
    expect(s.pruneExpired(2_000)).toBe(2);
    expect(s.session('live', 2_000)).not.toBeNull();
    expect(s.takeResetToken('live-r', 2_000)).toBe(id);
    // 지운 줄은 시각을 되돌려도 없다
    expect(s.session('old', 0)).toBeNull();
    expect(s.takeResetToken('old-r', 0)).toBeNull();
  });

  it('replay store drops saves past 30 days', () => {
    const r = createMemoryReplayStore();
    const now = Date.now();
    r.saveGame({ ...saved, savedAt: now - SAVED_TTL_MS - 1 });
    const fresh = r.saveGame({ ...saved, savedAt: now });
    expect(r.pruneSaved(now)).toBe(1);
    expect(r.listSaved({ profileId: 'p1' }, now).map((g) => g.id)).toEqual([fresh]);
  });

  it('runs once at start and then every hour', () => {
    vi.useFakeTimers();
    const accounts = createMemoryAccountStore();
    const replays = createMemoryReplayStore();
    setAccountStore(accounts);
    setReplayStore(replays);
    const pa = vi.spyOn(accounts, 'pruneExpired');
    const pr = vi.spyOn(replays, 'pruneSaved');
    const stop = startCleanup();
    expect(pa).toHaveBeenCalledTimes(1);
    expect(pr).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(CLEANUP_INTERVAL_MS);
    expect(pa).toHaveBeenCalledTimes(2);
    expect(pr).toHaveBeenCalledTimes(2);
    stop();
    vi.advanceTimersByTime(CLEANUP_INTERVAL_MS * 3);
    expect(pa).toHaveBeenCalledTimes(2);
  });

  it('one failing store does not stop the other', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const accounts = createMemoryAccountStore();
    const replays = createMemoryReplayStore();
    setAccountStore(accounts);
    setReplayStore(replays);
    vi.spyOn(accounts, 'pruneExpired').mockImplementation(() => {
      throw new Error('locked');
    });
    const pr = vi.spyOn(replays, 'pruneSaved');
    runCleanup();
    expect(pr).toHaveBeenCalledTimes(1);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
