import { getAccountStore } from './auth/AccountStore.js';
import { getReplayStore } from './replay/ReplayStore.js';

export const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * 만료된 세션·재설정 토큰과 보관 기간이 지난 저장 판을 지운다 (개인정보처리방침 "1시간 안에 지웁니다", 리뷰 2026-12-08).
 * 한쪽이 실패해도 다른 쪽은 지운다
 */
export function runCleanup(now = Date.now()): void {
  try {
    getAccountStore().pruneExpired(now);
  } catch (e) {
    console.error('cleanup: accounts failed', e);
  }
  try {
    getReplayStore().pruneSaved(now);
  } catch (e) {
    console.error('cleanup: saved games failed', e);
  }
}

/** 지금 한 번, 그 뒤 1시간마다. 프로세스 종료를 막지 않는다. 돌려준 함수로 멈춘다 */
export function startCleanup(intervalMs = CLEANUP_INTERVAL_MS): () => void {
  runCleanup();
  const timer = setInterval(() => runCleanup(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
