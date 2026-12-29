import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import type { ProcessRegistry } from '../../agents/services/process-registry';
import { runManagedCommand } from '../../agents/utils/managed-command';
import type { KeyAgentStarter } from '../machine-keys.types';

const ADD_TIMEOUT_MS = 10_000;
const START_TIMEOUT_MS = 5_000;
const LOOK_EVERY_MS = 25;
/** Past the longest a connection takes to let its key in; the key goes by itself then, whoever is left to end the agent. */
const LIFE_S = 90;

/**
 * An ssh-agent for one connection, on a socket in a folder only this user may
 * enter. The key reaches it over stdin and stands on no command line.
 */
export function keyAgents(processes: ProcessRegistry): KeyAgentStarter {
  return async (privateKey) => {
    const folder = mkdtempSync(join(tmpdir(), 'geniro-'));
    const socket = join(folder, 'a');
    const life = new AbortController();
    let running = true;
    const ended = runManagedCommand({
      label: 'machine-key:agent',
      command: '/usr/bin/ssh-agent',
      args: ['-D', '-a', socket],
      timeoutMs: LIFE_S * 1000,
      signal: life.signal,
      processes,
    }).finally(() => {
      running = false;
      rmSync(folder, { recursive: true, force: true });
    });
    void ended.catch(() => undefined);
    const until = Date.now() + START_TIMEOUT_MS;
    while (running && !existsSync(socket) && Date.now() < until) {
      await sleep(LOOK_EVERY_MS);
    }
    const { code } = await runManagedCommand({
      label: 'machine-key:add',
      command: '/usr/bin/ssh-add',
      args: ['-q', '-t', String(LIFE_S), '-'],
      stdin: privateKey,
      env: { SSH_AUTH_SOCK: socket },
      timeoutMs: ADD_TIMEOUT_MS,
      processes,
    });
    if (code !== 0) {
      life.abort();
      return null;
    }
    return { socket, end: () => life.abort() };
  };
}
