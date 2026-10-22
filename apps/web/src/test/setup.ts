import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeAll } from "vitest";

// Node 25 의 실험적 전역 localStorage 가 jsdom 의 것을 덮어 쓰므로 메모리 구현으로 고정한다.
class MemoryStorage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
}
Object.defineProperty(window, "localStorage", { value: new MemoryStorage(), configurable: true });

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

// 페이지는 lazy 로 나뉘어 있다. 테스트 파일의 vi.mock 이 걸린 뒤(beforeAll)에 미리 불러 두어 화면이 바로 그려지게 한다.
// lazy 로딩 자체(LOADING_01)는 loading.test.tsx 가 따로 본다
beforeAll(async () => {
  await (await import("../App")).preloadPages();
});
