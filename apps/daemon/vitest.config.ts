import { defineConfig } from 'vitest/config';

import { SUITE_GLOBAL_SETUP, SUITE_TIMEZONE } from '../../vitest.base';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    // Files reuse a worker process instead of starting Electron-as-node for
    // each one. The setup file gives every file a fresh module registry, resets
    // the module-scope sleep watch between tests and fails a file that leaves
    // process state behind.
    setupFiles: ['src/__tests__/setup.ts'],
    globalSetup: SUITE_GLOBAL_SETUP,
    isolate: false,
    // Pinned, and not UTC — see `SUITE_TIMEZONE`. The stats module derives a
    // calendar day from LOCAL date parts, and under UTC a UTC-derived
    // implementation passes those assertions too. Spelled here rather than
    // inherited because this config does not extend the base one.
    env: { TZ: SUITE_TIMEZONE },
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
