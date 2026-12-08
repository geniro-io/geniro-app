import { describe, expect, it } from 'vitest';

import type { ScriptShellHook } from '../adapters/adapter.types';
import { ProcessRegistry } from '../services/process-registry';
import { runShellHooks } from './script-shell-hooks';

function hook(command: string, timeoutMs = 5000): ScriptShellHook {
  return { command, timeoutMs, env: {}, source: 'settings.json' };
}

function run(...hooks: ScriptShellHook[]) {
  return runShellHooks(hooks, {
    command: 'git push',
    cwd: '/tmp',
    mode: 'ask',
    callId: 'row-1',
    env: {},
    processes: new ProcessRegistry(),
    signal: new AbortController().signal,
  });
}

const printing = (json: unknown): ScriptShellHook =>
  hook(`printf '%s' '${JSON.stringify(json)}'`);

describe('runShellHooks', () => {
  it('lets a command through a hook that exits 0 printing nothing or plain text', async () => {
    expect(await run(hook('true'), hook('echo checked'))).toBeNull();
  });

  it("denies with the hook's reason on a JSON deny, a block decision or continue: false", async () => {
    expect(
      await run(
        printing({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: 'no pushes today',
          },
        }),
      ),
    ).toEqual({ kind: 'deny', reason: 'no pushes today' });
    expect(
      await run(printing({ decision: 'block', reason: 'blocked' })),
    ).toEqual({ kind: 'deny', reason: 'blocked' });
    expect(
      await run(printing({ continue: false, stopReason: 'stop here' })),
    ).toEqual({ kind: 'deny', reason: 'stop here' });
  });

  it('refuses a command a hook rewrote, since a script does not apply the rewrite', async () => {
    const verdict = await run(
      printing({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          updatedInput: { command: 'git push --dry-run' },
        },
      }),
    );
    expect(verdict).toMatchObject({ kind: 'deny' });
    expect(verdict?.kind === 'deny' ? verdict.reason : '').toMatch(/rewrote/);
  });

  it('asks when one hook asks and none denies, and a later deny still wins', async () => {
    const ask = printing({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
      },
    });
    expect(await run(ask, hook('true'))).toEqual({ kind: 'ask' });
    expect(await run(ask, hook('echo no 1>&2; exit 2'))).toEqual({
      kind: 'deny',
      reason: 'no',
    });
  });

  it('fails closed on another exit code, unreadable JSON or a timeout', async () => {
    for (const failing of [
      hook('exit 1'),
      hook("printf '{not json'"),
      hook('sleep 5', 200),
    ]) {
      expect(await run(failing)).toMatchObject({ kind: 'deny' });
    }
  });
});
