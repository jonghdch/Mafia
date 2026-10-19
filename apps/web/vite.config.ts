import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // 개발 중 HTTP API 는 같은 출처로 부르고 게임 서버로 넘긴다.
  server: { proxy: { "/api": "http://localhost:2567" } },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: { modules: { classNameStrategy: "non-scoped" } },
  },
});
