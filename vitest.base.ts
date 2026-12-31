import { resolve } from 'node:path';

import swc from 'unplugin-swc';

/**
 * The timezone every suite runs in.
 *
 * Pinned, and deliberately NOT UTC. Several tests assert that a calendar day is
 * derived from LOCAL date parts rather than UTC ones — which day a turn's spend
 * is filed under is what the whole per-day chart is keyed on — and under UTC
 * those assertions hold for a UTC implementation too, so they certified a
 * behaviour nothing verified in the environment CI actually runs. This zone is
 * behind UTC and observes daylight saving, so a UTC-derived key produces the
 * wrong day and a fixed-86,400,000ms day-walk drifts an hour across a
 * transition — both of which the existing assertions then catch.
 */
export const SUITE_TIMEZONE = 'America/Los_Angeles';

/**
 * `__GENIRO_COMMIT_TRAILERS` empty: inside a Geniro agent shell a spec's own commits would get that agent as co-author.
 * `GIT_TEMPLATE_DIR` empty: a new repository gets none of git's sample files, most of what `git init` writes; a spec makes the `hooks` folder it needs.
 */
export const SUITE_ENV = {
  TZ: SUITE_TIMEZONE,
  __GENIRO_COMMIT_TRAILERS: '',
  GIT_TEMPLATE_DIR: '',
};

/**
 * Half the cores for each app suite: `pnpm test:unit` runs the daemon's and the
 * UI's at once, and a full pool for each put twice as many busy workers as cores
 * on the machine.
 */
export const APP_SUITE_WORKERS = '50%';

/** See `vitest.tmpdir.ts`: no suite leaves anything in the system temp directory. */
export const SUITE_GLOBAL_SETUP = [
  resolve(import.meta.dirname, 'vitest.tmpdir.ts'),
];

export const defineBaseConfig = () => ({
  test: {
    env: SUITE_ENV,
    globalSetup: SUITE_GLOBAL_SETUP,
  },
  plugins: [
    swc.vite({
      jsc: {
        parser: {
          syntax: 'typescript',
          tsx: true,
          decorators: true,
        },
        transform: {
          react: {
            runtime: 'automatic',
          },
          legacyDecorator: true,
          decoratorMetadata: true,
        },
      },
      module: { type: 'es6' },
    }),
  ],
  resolve: {
    tsconfigPaths: true,
  },
  oxc: false as const,
});
