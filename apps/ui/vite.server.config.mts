import { resolve } from 'node:path';

import { defineConfig } from 'vite';

import pkg from './package.json' with { type: 'json' };

/**
 * Geniro without a window: one file with everything in it, run by plain Node
 * on a machine of the user's own. It is the app's main process with
 * `src/server/electron.ts` standing in for Electron.
 */
export default defineConfig({
  define: {
    'process.env.GENIRO_BUILD_VERSION': JSON.stringify(pkg.version),
  },
  resolve: {
    alias: { electron: resolve(import.meta.dirname, 'src/server/electron.ts') },
  },
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: resolve(import.meta.dirname, 'src/server/index.ts'),
    outDir: resolve(import.meta.dirname, 'out/server'),
    emptyOutDir: true,
    target: 'node24',
    rolldownOptions: { output: { format: 'cjs', entryFileNames: 'index.js' } },
  },
});
