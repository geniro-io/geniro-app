import { defineConfig } from 'vitest/config';

import {
  APP_SUITE_WORKERS,
  SUITE_ENV,
  SUITE_GLOBAL_SETUP,
} from '../../vitest.base';

export default defineConfig({
  test: {
    environment: 'node',
    // Files reuse a worker process instead of starting Electron-as-node for
    // each one. The setup file gives every file a fresh module registry, resets
    // the module-scope sleep watch between tests and fails a file that leaves
    // process state behind.
    setupFiles: ['src/__tests__/setup.ts'],
    globalSetup: SUITE_GLOBAL_SETUP,
    isolate: false,
    // The setup file's own limit, which counts the worker's heartbeats.
    testTimeout: 0,
    // A test the limit abandons keeps its slot: at the default 5, the fifth one
    // stalls the run.
    maxConcurrency: 10_000,
    maxWorkers: APP_SUITE_WORKERS,
    // Pinned, and not UTC — see `SUITE_TIMEZONE`. The stats module derives a
    // calendar day from LOCAL date parts, and under UTC a UTC-derived
    // implementation passes those assertions too. Spelled here rather than
    // inherited because this config does not extend the base one.
    env: SUITE_ENV,
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.spec.ts'],
          exclude: ['src/**/*.boot.spec.ts'],
        },
      },
      // Compiled before the first of them runs, and only when one does.
      {
        test: {
          name: 'boot',
          include: ['src/**/*.boot.spec.ts'],
          globalSetup: ['src/__tests__/compiled-daemon.ts'],
        },
      },
    ],
  },
  // `@packages/*` from SOURCE, through the root tsconfig's paths — what every
  // other workspace's suite already does via `defineBaseConfig`. Without it the
  // import resolved through each package's `exports` to its BUILT `dist/`, so
  // this suite tested whatever a package was last compiled as: after a pull,
  // until the next `pnpm build`, `run.dao.spec` failed on a `TimestampsEntity`
  // fix that was already in the source — and a regression in a package's
  // source would pass here just as quietly until somebody rebuilt it.
  resolve: { tsconfigPaths: true },
});
