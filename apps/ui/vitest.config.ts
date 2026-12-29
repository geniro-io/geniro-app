import { resolve } from 'node:path';

import { defineConfig, mergeConfig } from 'vitest/config';

import { APP_SUITE_WORKERS, defineBaseConfig } from '../../vitest.base';
import pkg from './package.json';
import { changelogPlugin } from './scripts/changelog.ts';
import { reactCompilerForSpecs } from './scripts/react-compiler.ts';

// Default environment is node; component tests opt into jsdom per-file via the
// `// @vitest-environment jsdom` pragma on line 1.
export default mergeConfig(
  defineBaseConfig(),
  defineConfig({
    plugins: [
      changelogPlugin(resolve(import.meta.dirname, '..', '..')),
      reactCompilerForSpecs(),
    ],
    test: {
      name: pkg.name,
      environment: 'node',
      include: ['src/**/*.spec.{ts,tsx}', 'scripts/**/*.spec.ts'],
      // Files reuse a worker process instead of starting Electron-as-node and
      // loading jsdom for each one; the setup file gives every file fresh
      // globals, a window and a module registry of its own.
      execArgv: [
        '--require',
        resolve(import.meta.dirname, 'src/__tests__/node-globals.cjs'),
      ],
      setupFiles: ['src/__tests__/setup.ts'],
      isolate: false,
      // The setup file's own limit, which counts the worker's heartbeats.
      testTimeout: 0,
      maxWorkers: APP_SUITE_WORKERS,
      // Its grammars are registered in place, by the markdown editor too, so a
      // file shares them with the next one unless the registry reset reaches it.
      // The editor's and its preview's ESM entries import stylesheets.
      server: { deps: { inline: ['refractor', /@uiw\/react-/] } },
    },
  }),
);
