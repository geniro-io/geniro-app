import { realpathSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import type { RunDao } from '../../agents/dao/run.dao';
import { ActionCommandService } from '../../agents/services/action-command.service';
import type { CodeAccountService } from '../../agents/services/code-account.service';
import type { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import { MonitorBroker } from '../../agents/services/monitor.broker';
import { MonitorRegistry } from '../../agents/services/monitor.registry';
import { ProcessRegistry } from '../../agents/services/process-registry';
import {
  installChildKillGuard,
  KILL_GUARD_USER_ZDOTDIR_ENV,
} from '../../agents/utils/child-kill-guard';
import type { ScriptCallScope } from '../../mcp/code-mode/script-capability';
import { ShellCapability } from '../../mcp/code-mode/shell/shell.capability';
import { chosenAccount, unreadableAccount } from '../__tests__/chosen-account';

const SHOW = 'printf "%s|%s" "$GH_CONFIG_DIR" "$GH_TOKEN"';
const AS_WORK = '/data/work|';
const AS_ITS_TURN = '/data/turn-agent|';

/** The commands Geniro itself runs for a thread's agent, each as a real process. */
describe('a command run for an agent acts as the GitHub account its turn was started as', () => {
  let dir: string;
  let uninstall: () => void;
  const processes = new ProcessRegistry();

  beforeEach(() => {
    dir = realpathSync(tempDir('code-account-commands-'));
    vi.stubEnv('HOME', dir);
    vi.stubEnv('ZDOTDIR', dir);
    vi.stubEnv(KILL_GUARD_USER_ZDOTDIR_ENV, undefined);
    vi.stubEnv('GH_TOKEN', 'of-the-active-account');
    uninstall = installChildKillGuard(join(dir, 'kill-guard'));
  });

  afterEach(() => {
    uninstall();
    vi.unstubAllEnvs();
  });

  const shell = (accounts: CodeAccountService): Promise<unknown> => {
    const run = new ShellCapability(
      {} as GeniroToolsModeService,
      processes,
      undefined,
      accounts,
    ).functions.get('run');
    const prepared = run?.prepare([SHOW], dir);
    return Promise.resolve(
      prepared?.run({
        runId: 'run-1',
        caller: 'agent',
        roots: async () => [dir],
        signal: new AbortController().signal,
        charge: () => undefined,
      } as unknown as ScriptCallScope),
    );
  };

  const button = (accounts: CodeAccountService, caller?: string) =>
    new ActionCommandService(
      {} as never,
      {} as RunDao,
      processes,
      accounts,
    ).run(
      'run-1',
      { argv: ['/bin/sh', '-c', SHOW], cwd: dir, timeoutMs: 10_000 } as never,
      new AbortController().signal,
      caller,
    );

  it('sh.run', async () => {
    expect(await shell(chosenAccount())).toMatchObject({
      stdout: AS_ITS_TURN,
    });
    await expect(shell(unreadableAccount())).rejects.toThrow(
      'nothing was started',
    );
  });

  it('a button and a goal’s check', async () => {
    expect((await button(chosenAccount())).result).toMatchObject({
      state: 'succeeded',
      outputTail: AS_WORK,
    });
    expect((await button(chosenAccount(), 'agent')).result).toMatchObject({
      outputTail: AS_ITS_TURN,
    });
    expect(await button(unreadableAccount())).toMatchObject({
      result: { state: 'failed', error: 'nothing was started' },
      noExit: 'not_started',
    });
  });

  it('a monitor', async () => {
    const registry = new MonitorRegistry(processes);
    registry.noteUsedIds('run-1', []);
    const lines = new Promise<string[]>((resolve) => {
      registry.subscribe((event) => {
        if (event.type === 'end') {
          resolve(event.batch?.lines ?? []);
        }
      });
    });
    const broker = new MonitorBroker(
      registry,
      {} as never,
      {} as never,
      chosenAccount(),
    );
    broker.register('run-1', 'agent', {
      ownerOf: (caller) => ({
        owner: {
          runId: 'run-1',
          memberId: 'agent',
          caller,
          callId: null,
          conversationId: null,
          target: 'chat',
        },
        cwd: dir,
      }),
    });
    await broker.start(
      'run-1',
      'agent',
      { command: SHOW, description: 'who', timeoutMs: 10_000 },
      'agent',
    );
    expect(await lines).toEqual([AS_ITS_TURN]);
  });
});
