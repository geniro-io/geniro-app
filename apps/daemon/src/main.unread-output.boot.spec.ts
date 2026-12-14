import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  BOOT_TIMEOUT_MS,
  bootDaemon,
  type BootedDaemon,
  STOP_TIMEOUT_MS,
  stopDaemon,
  stopDaemons,
} from './__tests__/boot-daemon';
import {
  DAEMON_CRASH_MARK_NAME,
  DAEMON_LAST_ERROR_NAME,
} from './utils/handshake';
import { DEBUG_LOG_DIR_NAME } from './v1/diagnostics/utils/debug-sink';

let userData: string;
let daemon: BootedDaemon;

function debugLogLines(): string[] {
  const dir = join(userData, DEBUG_LOG_DIR_NAME);
  return readdirSync(dir).flatMap((name) =>
    readFileSync(join(dir, name), 'utf8').split('\n'),
  );
}

beforeAll(async () => {
  userData = mkdtempSync(join(tmpdir(), 'geniro-unread-output-'));
  daemon = await bootDaemon(userData, {}, { unreadOutput: true });
}, BOOT_TIMEOUT_MS + 5_000);

afterAll(async () => {
  await stopDaemons();
  rmSync(userData, { recursive: true, force: true });
}, STOP_TIMEOUT_MS + 5_000);

describe('a daemon whose output nobody reads any more', () => {
  it('serves, and notes the lost stream once in its debug log', async () => {
    const lost = () =>
      debugLogLines().filter((line) => line.includes('stdout can no longer'));
    await vi.waitFor(() => expect(lost()).toHaveLength(1), { timeout: 5_000 });

    const { host, port } = daemon.info;
    const res = await fetch(`http://${host}:${port}/health/check`);
    await res.arrayBuffer();

    expect(res.status).toBe(200);
    expect(lost()).toHaveLength(1);
    expect(daemon.child.exitCode).toBeNull();
  });

  it(
    'stops on request without reading as a crash',
    async () => {
      await stopDaemon(daemon.child);

      expect(daemon.child.signalCode).toBe('SIGTERM');
      expect(existsSync(join(userData, DAEMON_CRASH_MARK_NAME))).toBe(false);
      expect(existsSync(join(userData, DAEMON_LAST_ERROR_NAME))).toBe(false);
    },
    STOP_TIMEOUT_MS + 5_000,
  );
});
