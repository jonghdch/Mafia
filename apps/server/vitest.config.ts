import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 30_000,
    // threads: the default forks pool fails to deserialize IPC on Node 25 with vitest 2
    pool: 'threads',
    // each file boots its own Colyseus server; keep them sequential
    fileParallelism: false,
  },
});
