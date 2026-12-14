import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

export const REPO = resolve(import.meta.dirname, '../..');
export const TEAM_SLUG = 'dev-team';
export const BIG_RUN_ID = 'perf-big-thread';

const electron = createRequire(import.meta.url)('electron');

export function assertScratch(userData) {
  if (
    userData === undefined ||
    userData.includes('Library/Application Support/Geniro') ||
    userData.endsWith('/.geniro')
  ) {
    throw new Error('pass a scratch userData folder, never a real profile');
  }
}

/** The built daemon on `userData`, resolved once it answers its ready line. */
export function startDaemon(userData, port) {
  const child = spawn(electron, [join(REPO, 'apps/daemon/dist/main.js')], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      GENIRO_USER_DATA: userData,
      GENIRO_STAND: '1',
      GENIRO_PORT: String(port),
      CLAUDE_CONFIG_DIR: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let tail = '';
  child.stderr.on('data', (chunk) => {
    tail = (tail + chunk).slice(-4000);
  });
  return new Promise((done, fail) => {
    child.stdout.on('data', (chunk) => {
      tail = (tail + chunk).slice(-4000);
      if (!String(chunk).includes('GENIRO_DAEMON_READY')) {
        return;
      }
      const { token, port: bound } = JSON.parse(
        readFileSync(join(userData, 'daemon.json'), 'utf8'),
      );
      const base = `http://127.0.0.1:${bound}`;
      done({
        base,
        headers: { authorization: `Bearer ${token}` },
        stop: () =>
          new Promise((stopped) => {
            child.once('exit', stopped);
            child.kill('SIGTERM');
          }),
      });
    });
    child.once('exit', (code) =>
      fail(new Error(`daemon exited ${code} before it was ready:\n${tail}`)),
    );
  });
}
