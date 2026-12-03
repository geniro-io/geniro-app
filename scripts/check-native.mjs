#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const PROBE = `
const Database = require('better-sqlite3');
const db = new Database(':memory:');
const { version } = db.prepare('select sqlite_version() as version').get();
db.close();
const binary = Object.keys(require.cache).find((file) => file.endsWith('.node'));
process.stdout.write(JSON.stringify({ binary, sqlite: version, electron: process.versions.electron }));
`;

export function electronBinary(root) {
  return createRequire(join(root, 'apps', 'daemon', 'package.json'))(
    'electron',
  );
}

function reasonOf(error) {
  const stderr = String(error?.stderr ?? '').trim();
  const thrown = stderr.split('\n').find((line) => /^\w*Error\b/.test(line));
  return thrown ?? (stderr || String(error?.message ?? error));
}

/** Opens a database with better-sqlite3 under Electron's Node, resolving the module from `moduleDir` — the daemon's folder by default, as the daemon and its tests do. */
export function betterSqliteUnderElectron({
  root = REPO_ROOT,
  moduleDir = join(root, 'apps', 'daemon'),
  electron,
  env = process.env,
} = {}) {
  try {
    const output = execFileSync(electron ?? electronBinary(root), ['-e', PROBE], {
      cwd: moduleDir,
      env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
    });
    return { ok: true, ...JSON.parse(output) };
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
}

if (import.meta.main) {
  const result = betterSqliteUnderElectron();
  if (result.ok) {
    console.log(
      `better-sqlite3 loads under Electron ${result.electron} (SQLite ${result.sqlite}) from ${relative(REPO_ROOT, result.binary)}`,
    );
  } else {
    console.error(
      `better-sqlite3 does not load under Electron's Node: ${result.reason}`,
    );
    process.exitCode = 1;
  }
}
