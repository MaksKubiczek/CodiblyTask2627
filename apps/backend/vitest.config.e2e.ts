import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // e2e tests talk to a real (possibly remote, serverless) database: a Neon compute waking up
    // from scale-to-zero can take seconds, so the default 5 s timeout would make tests flaky.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // One file at a time: the files share one database.
    fileParallelism: false,
  },
});
