import { execFile } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    /** `apps/daemon` of the compiled copy the boot specs launch. */
    compiledDaemonDir: string;
  }
}

const REPO = join(__dirname, '..', '..', '..', '..');
const DAEMON = join('apps', 'daemon');
// Not `bin/swc.js`: its `process.title` puts a Dock icon up under Electron.
const SWC_CLI = join(
  REPO,
  'node_modules',
  '@swc',
  'cli',
  'lib',
  'swc',
  'bin.js',
);

/** One workspace compiled into `out` the way its own `build` script does, its dependencies linked from the repository. */
async function compile(workspace: string, out: string): Promise<void> {
  const from = join(REPO, workspace);
  const to = join(out, workspace);
  const modules = join(to, 'node_modules');
  mkdirSync(modules, { recursive: true });
  copyFileSync(join(from, 'package.json'), join(to, 'package.json'));
  // pnpm hoists: a workspace with nothing of its own gets no node_modules.
  const own = join(from, 'node_modules');
  for (const name of existsSync(own) ? readdirSync(own) : []) {
    if (!name.startsWith('.') && name !== '@packages') {
      symlinkSync(join(own, name), join(modules, name));
    }
  }
  symlinkSync(join(out, 'packages'), join(modules, '@packages'));
  await promisify(execFile)(
    process.execPath,
    [
      SWC_CLI,
      'src',
      '-d',
      join(to, 'dist'),
      '--config-file',
      join(REPO, '.swcrc'),
      '--strip-leading-paths',
      '--ignore',
      '**/*.spec.ts',
      '--ignore',
      '**/__tests__/**',
    ],
    { cwd: from, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
  );
}

/**
 * Compiles the daemon, its seeder and the workspace packages once per run,
 * before any boot spec: no test's time goes into it, and what a spec boots is
 * always the source as it is now, never a `dist/` somebody built earlier.
 */
export default async function compileDaemon(
  project: TestProject,
): Promise<() => void> {
  const out = mkdtempSync(join(tmpdir(), 'geniro-compiled-daemon-'));
  symlinkSync(join(REPO, 'node_modules'), join(out, 'node_modules'));
  await Promise.all([
    compile(DAEMON, out),
    ...readdirSync(join(REPO, 'packages')).map((name) =>
      compile(join('packages', name), out),
    ),
  ]);
  project.provide('compiledDaemonDir', join(out, DAEMON));
  return () => rmSync(out, { recursive: true, force: true });
}
