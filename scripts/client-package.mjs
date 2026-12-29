import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE = join(import.meta.dirname, '..', 'packages', 'client');

/** The `geniro` command, as the Mac app and the server archive carry it: a package without dependencies. */
export function addClient(target) {
  if (!existsSync(join(PACKAGE, 'dist', 'cli', 'main.js'))) {
    throw new Error('packages/client is not built: run pnpm build first');
  }
  mkdirSync(target, { recursive: true });
  for (const part of ['dist', 'package.json']) {
    cpSync(join(PACKAGE, part), join(target, part), { recursive: true });
  }
}
