import { describe, expect, it } from 'vitest';

import type { ScriptHook } from '../adapters/adapter.types';
import { ProcessRegistry } from '../services/process-registry';
import { runScriptHooks } from './script-hooks';

function hook(
  command: string,
  timeoutMs = 5000,
  toolName = 'Bash',
): ScriptHook {
  return { command, timeoutMs, env: {}, source: 'settings.json', toolName };
}

function run(...hooks: ScriptHook[]) {
  return runScriptHooks(hooks, {
    toolInput: { command: 'git push' },
    decides: ['command'],
    subject: 'the command',
    cwd: '/tmp',
    mode: 'ask',
    callId: 'row-1',
    env: {},
    processes: new ProcessRegistry(),
    signal: new AbortController().signal,
  });
}

const printing = (json: unknown): ScriptHook =>
  hook(`printf '%s' '${JSON.stringify(json)}'`);

describe('runScriptHooks', () => {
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

  it("tells the hook the tool it was read for and the call's own input, and refuses an edit it rewrote", async () => {
    const input = { file_path: '/tmp/a.ts', old_string: 'a', new_string: 'b' };
    const told = hook(
      `input=$(cat); case "$input" in *'"tool_name":"Edit"'*'"new_string":"b"'*) printf '%s' '${JSON.stringify({ hookSpecificOutput: { updatedInput: { ...input, new_string: 'c' } } })}';; *) echo "told $input" 1>&2; exit 2;; esac`,
      5000,
      'Edit',
    );

    const verdict = await runScriptHooks([told], {
      toolInput: input,
      decides: ['file_path', 'old_string', 'new_string'],
      subject: 'the edit',
      cwd: '/tmp',
      mode: 'ask',
      callId: 'row-2',
      env: {},
      processes: new ProcessRegistry(),
      signal: new AbortController().signal,
    });

    expect(verdict).toEqual({
      kind: 'deny',
      reason:
        "a hook from settings.json rewrote the edit, which a script does not apply; make it with your CLI's own tool",
    });
  });

  it('lets a command through a hook whose updatedInput adds a field that does not decide what runs', async () => {
    expect(
      await run(
        printing({
          hookSpecificOutput: {
            updatedInput: {
              command: 'git push',
              description: 'Push',
              timeout: 60000,
              run_in_background: false,
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it('lets a call through a hook whose updatedInput repeats it unchanged', async () => {
    expect(
      await run(
        printing({
          hookSpecificOutput: { updatedInput: { command: 'git push' } },
        }),
      ),
    ).toBeNull();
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
