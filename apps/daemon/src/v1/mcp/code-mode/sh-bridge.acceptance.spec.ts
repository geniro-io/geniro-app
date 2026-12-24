import { chmod, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { heldTimer } from '../../../__tests__/frozen-clock';
import type { ScriptPermissionRules } from '../../agents/adapters/adapter.types';
import { ChatGrants } from '../../agents/services/chat-grants';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import { COMMAND_GRANT_OPTION } from '../../agents/utils/script-action-policy';
import { toolCallHandBackMs } from '../../agents/utils/tool-call-hand-back';
import type { McpGatewayService } from '../../mcp-registry/services/mcp-gateway.service';
import {
  buildExecuteServer,
  cardOf,
  EXECUTE_CALL,
  executeAnswerOf,
  executeCall,
  lendSink,
  listingOf,
  post,
  rpc,
  RUN_ID,
  type SinkOptions,
  waitFor,
} from './__tests__/execute-harness';
import { ScriptSandbox } from './script-sandbox';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

const made: string[] = [];
afterEach(async () => {
  await Promise.all(
    made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'sh-bridge-'));
  made.push(dir);
  return dir;
}

function build(shell = true, grants?: ChatGrants) {
  const modes = new GeniroToolsModeService();
  modes.set('code', { files: false, shell });
  const service = {
    offeredNames: () => [],
    copiesOff: () => new Map(),
  } as unknown as McpGatewayService;
  return buildExecuteServer(
    sandbox,
    modes,
    [],
    grants === undefined ? undefined : { service, grants },
  );
}

interface RunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
}

async function script(
  options: SinkOptions & { shell?: boolean; grants?: ChatGrants } = {},
) {
  const root = await folder();
  const built = build(options.shell ?? true, options.grants);
  const sink = lendSink(built.codeMode, {
    mode: 'auto',
    ...options,
    folder: root,
  });
  return { ...built, ...sink, root };
}

async function hookFile(dir: string, body: string): Promise<string> {
  const path = join(dir, 'hook.sh');
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
  return path;
}

describe('sh bridge — running a command', () => {
  it('runs a command in the chat folder and resolves with its exit code, stdout and stderr, written as a Bash row of the execute call', async () => {
    const { server, rows, root } = await script();

    const answer = executeAnswerOf(
      await executeCall(
        server,
        "return await sh.run('pwd; echo out; echo err 1>&2; exit 3');",
      ),
    );

    const result = answer.result as RunResult;
    expect(result.exitCode).toBe(3);
    expect(result.stdout).toBe(`${await realpath(root)}\nout\n`);
    expect(result.stderr).toBe('err\n');
    expect(result.timedOut).toBe(false);
    const call = rows.find(
      (row) => row.kind === 'tool_call' && row.payload.name === 'Bash',
    );
    expect(call?.payload).toMatchObject({
      input: { command: 'pwd; echo out; echo err 1>&2; exit 3' },
      parentCallId: EXECUTE_CALL,
    });
  });

  it('reads an unmatched glob and an unquoted variable as sh does, in one file for a path with a space', async () => {
    const { server } = await script();
    const line =
      'for f in none/*.log; do echo "$f"; done; x="a b"; for i in $x; do echo "<$i>"; done; echo kept > $x; ls';

    const answer = executeAnswerOf(
      await executeCall(
        server,
        `return await sh.run(${JSON.stringify(line)});`,
      ),
    );

    expect(answer.result).toMatchObject({
      exitCode: 0,
      stdout: 'none/*.log\n<a>\n<b>\na b\n',
      stderr: '',
    });
  });

  it('stops a command at its own timeout, past the script limit counting only the script', async () => {
    const { server } = await script();

    const answer = executeAnswerOf(
      await executeCall(
        server,
        "return await sh.run('sleep 5', { timeoutMs: 300 });",
      ),
    );

    expect(answer.result).toMatchObject({ exitCode: null, timedOut: true });
  });

  it('refuses a command that sends work to the background, and the script goes on', async () => {
    const { server } = await script();

    const answer = executeAnswerOf(
      await executeCall(
        server,
        `
          let refused = null;
          try { await sh.run('sleep 30 &'); } catch (e) { refused = e.message; }
          const next = await sh.run('echo next');
          return { refused, next: next.stdout };
        `,
      ),
    );

    expect(answer.result).toEqual({
      refused: expect.stringMatching(/background/) as unknown,
      next: 'next\n',
    });
  });
});

describe('sh bridge — a script that fails after running commands', () => {
  it('lists a command that exited non-zero as failed and one stopped or killed before it ended as unknown, so none of them reads as done', async () => {
    const { server, rows } = await script();

    const answer = executeAnswerOf(
      await executeCall(
        server,
        `
          await sh.run('true');
          await sh.run('exit 3');
          await sh.run('sleep 5', { timeoutMs: 300 });
          await sh.run('kill -KILL $$');
          throw new Error('boom');
        `,
      ),
    );

    expect(
      answer.started?.calls.map(({ call, state }) => [call, state]),
    ).toEqual([
      ['sh.run("true")', 'done'],
      ['sh.run("exit 3")', 'failed'],
      ['sh.run("sleep 5",{"timeoutMs":300})', 'unknown'],
      ['sh.run("kill -KILL $$")', 'unknown'],
    ]);
    const answered = rows.filter(
      (row) => row.kind === 'tool_result' && row.payload.name === 'Bash',
    );
    expect(answered.map((row) => row.payload.outcome)).toEqual([
      undefined,
      undefined,
      'unknown',
      'unknown',
    ]);
  });
});

describe('sh bridge — the folder a command runs in', () => {
  it('refuses a cwd outside the chat folders as a folder the chat may not use', async () => {
    const { server } = await script();
    const outside = await folder();

    const answer = executeAnswerOf(
      await executeCall(
        server,
        `return await sh.run('pwd', { cwd: ${JSON.stringify(outside)} });`,
      ),
    );

    expect(answer.error?.message).toContain(
      `${outside} is outside the folders this chat may use`,
    );
  });
});

describe('sh bridge — approval modes', () => {
  for (const [mode, readOnly] of [
    ['plan', false],
    ['ask', true],
  ] as const) {
    it(`refuses a command in ${readOnly ? 'a read-only run' : mode} mode, inside the script`, async () => {
      const { server, rows } = await script({ mode, readOnly });

      const answer = executeAnswerOf(
        await executeCall(server, "return await sh.run('echo hi');"),
      );

      expect(answer.error?.message).toMatch(/not allowed while this chat/);
      expect(rows.some((row) => row.kind === 'approval_request')).toBe(false);
    });
  }

  it("refuses a command where the CLI's own runner holds the mode (codex outside auto)", async () => {
    const { server } = await script({
      mode: 'ask',
      shellRefusal: "use codex's own shell",
    });

    const answer = executeAnswerOf(
      await executeCall(server, "return await sh.run('echo hi');"),
    );

    expect(answer.error?.message).toMatch(/use codex's own shell/);
  });

  it('puts a command to the user in ask mode, runs it on Approve, and an "allow commands starting with" answer stops later cards for that prefix only', async () => {
    const grants = new ChatGrants();
    const { server, rows, approvals } = await script({ mode: 'ask', grants });

    const first = executeCall(
      server,
      "return (await sh.run('echo -n one')).stdout;",
    );
    const card = await cardOf(rows);
    expect(card.payload).toMatchObject({
      toolName: 'Bash',
      input: { command: 'echo -n one' },
      options: [
        expect.objectContaining({ id: COMMAND_GRANT_OPTION, allow: true }),
      ],
    });
    expect(
      approvals.resolve(
        RUN_ID,
        String(card.payload.id),
        true,
        undefined,
        COMMAND_GRANT_OPTION,
      ),
    ).toBe(true);
    expect(executeAnswerOf(await first).result).toBe('one');

    const second = executeAnswerOf(
      await executeCall(server, "return (await sh.run('echo -n two')).stdout;"),
    );
    expect(second.result).toBe('two');
    expect(rows.filter((row) => row.kind === 'approval_request')).toHaveLength(
      1,
    );

    const other = executeCall(server, "return (await sh.run('ls')).exitCode;");
    await waitFor(
      () =>
        rows.filter((row) => row.kind === 'approval_request').length === 2
          ? true
          : undefined,
      'a second card',
    );
    const denied = rows.filter((row) => row.kind === 'approval_request')[1];
    approvals.resolve(RUN_ID, String(denied?.payload.id), false);
    expect(executeAnswerOf(await other).error?.message).toMatch(
      /the user denied sh\.run/,
    );
  });
});

describe('sh bridge — a script handed back while a card waits', () => {
  it('names the call it stopped at and the calls that already ran, with their results, in its answer and in the next message, and says not to run them again', async () => {
    const { server, rows, approvals, deliverLater, root } = await script({
      mode: 'ask',
      toolCallDeadlineMs: 2000,
      rules: {
        allow: [{ kind: 'command', match: 'prefix', command: 'touch' }],
        ask: [],
        deny: [],
      },
    });

    const handBack = heldTimer(toolCallHandBackMs(2000));
    const run = executeCall(
      server,
      "await sh.run('touch first.txt'); await sh.run('mkdir second'); await sh.run('touch third.txt'); return 'done';",
    );
    const card = await cardOf(rows);
    handBack();
    const answer = executeAnswerOf(await run);

    expect(answer.error?.kind).toBe('waiting');
    expect(answer.error?.message).toMatch(
      /^waiting for the user's decision on sh\.run\("mkdir second"\): the script stopped at that call, and nothing it had after it ran\./,
    );
    expect(answer.error?.message).toContain(
      'These calls of the script already ran; do not make them again:\n- sh.run("touch first.txt") → {"exitCode":0',
    );
    expect(answer.error?.message).not.toContain('- sh.run("mkdir second")');
    expect(answer.effects).toEqual({
      filesChanged: [],
      commands: 1,
      mcpCalls: 0,
      refused: [],
    });

    approvals.resolve(RUN_ID, String(card.payload.id), true);
    await waitFor(
      () => (deliverLater.mock.calls.length > 0 ? true : undefined),
      'the late result',
    );
    const late = String(deliverLater.mock.calls[0]?.[1]);
    expect(late).toMatch(
      /^The sh\.run\("mkdir second"\) call your execute script was waiting on has finished: \{"exitCode":0/,
    );
    expect(late).toContain(
      'The script stopped at this call: nothing it had after it ran. Do not make this call again.',
    );
    expect(late).toContain('- sh.run("touch first.txt") → {"exitCode":0');
    expect(late).toContain('- sh.run("mkdir second") → {"exitCode":0');
    const { stat: statOf } = await import('node:fs/promises');
    expect((await statOf(join(root, 'second'))).isDirectory()).toBe(true);
    await expect(statOf(join(root, 'third.txt'))).rejects.toThrow(/ENOENT/);
  });
});

describe("sh bridge — the CLI's own rules and hooks", () => {
  const rules: ScriptPermissionRules = {
    deny: [{ kind: 'command', match: 'prefix', command: 'rm' }],
    ask: [{ kind: 'command', match: 'prefix', command: 'git push' }],
    allow: [],
  };

  it('a deny rule refuses a command even in auto, one command of a compound line included', async () => {
    const { server } = await script({ rules });

    const answer = executeAnswerOf(
      await executeCall(server, "return await sh.run('echo a && rm -rf x');"),
    );

    expect(answer.error?.message).toMatch(
      /denied by your CLI's permission rules/,
    );
  });

  it("refuses a denied program behind a wrapper or a variable with no card, as the CLI's own shell tool does", async () => {
    const { server, rows, root } = await script({
      rules: {
        deny: [{ kind: 'command', match: 'prefix', command: 'mkdir' }],
        ask: [],
        allow: [],
      },
    });

    for (const line of ['env mkdir a', 'command mkdir b', 'MK=mkdir; $MK c']) {
      const answer = executeAnswerOf(
        await executeCall(
          server,
          `return await sh.run(${JSON.stringify(line)});`,
        ),
      );
      expect(answer.error?.message).toMatch(
        /denied by your CLI's permission rules/,
      );
    }
    expect(rows.some((row) => row.kind === 'approval_request')).toBe(false);
    const { readdir } = await import('node:fs/promises');
    expect(await readdir(root)).toEqual([]);
  });

  it('an ask rule puts a command on a card even in auto', async () => {
    const { server, rows, approvals } = await script({ rules });

    const run = executeCall(
      server,
      "return await sh.run('git push origin x');",
    );
    const card = await cardOf(rows);
    approvals.resolve(RUN_ID, String(card.payload.id), false);

    expect(executeAnswerOf(await run).error?.message).toMatch(/denied/);
  });

  it('runs a loop with a parameter and a redirection in auto with no card while the rules stand', async () => {
    const { server, rows } = await script({ rules });

    const answer = executeAnswerOf(
      await executeCall(
        server,
        'return await sh.run(\'for n in 1 2; do echo "#$n"; done 2>/dev/null\');',
      ),
    );

    expect((answer.result as RunResult).stdout).toBe('#1\n#2\n');
    expect(rows.some((row) => row.kind === 'approval_request')).toBe(false);
  });

  it('runs in auto a line it cannot read beside ask rules with no card, and puts one naming an ask rule on a card', async () => {
    const { server, rows, approvals } = await script({
      rules: { ...rules, deny: [] },
    });

    const answer = executeAnswerOf(
      await executeCall(
        server,
        "return (await sh.run('t=0; for o in 1 2; do t=$((t+o)); done; echo $t')).stdout;",
      ),
    );
    expect(answer.result).toBe('3\n');
    expect(rows.some((row) => row.kind === 'approval_request')).toBe(false);

    const run = executeCall(
      server,
      "return await sh.run('git push origin x; echo $((1+1))');",
    );
    const card = await cardOf(rows);
    approvals.resolve(RUN_ID, String(card.payload.id), false);
    expect(executeAnswerOf(await run).error?.message).toMatch(/denied/);
  });

  it('puts a line it cannot read on a card in auto while a deny rule stands', async () => {
    const { server, rows, approvals } = await script({ rules });

    const run = executeCall(server, "return await sh.run('echo $((1+1))');");
    const card = await cardOf(rows);
    approvals.resolve(RUN_ID, String(card.payload.id), false);

    expect(executeAnswerOf(await run).error?.message).toMatch(/denied/);
  });

  it('puts a line it cannot read on a card in auto beside ask rules while a file change is denied', async () => {
    const { server, rows, approvals } = await script({
      rules: {
        ...rules,
        deny: [{ kind: 'edit', base: '/', pattern: 'locked.txt' }],
      },
    });

    const run = executeCall(server, "return await sh.run('echo $((1+1))');");
    const card = await cardOf(rows);
    approvals.resolve(RUN_ID, String(card.payload.id), false);

    expect(executeAnswerOf(await run).error?.message).toMatch(/denied/);
  });

  it("a hook that exits 2 refuses the command with the hook's own words; the command never runs", async () => {
    const root = await folder();
    const hook = await hookFile(root, 'echo "not this one" 1>&2; exit 2');
    const { server } = await script({
      hooks: [
        {
          command: hook,
          timeoutMs: 5000,
          env: {},
          source: 'settings.json',
          toolName: 'Bash',
        },
      ],
    });

    const answer = executeAnswerOf(
      await executeCall(server, "return await sh.run('touch ran.txt');"),
    );

    expect(answer.error?.message).toBe('not this one');
  });

  it('receives the call on stdin as Claude Code sends it, and a JSON ask raises a card in auto', async () => {
    const root = await folder();
    const seen = join(root, 'seen.json');
    const hook = await hookFile(
      root,
      `cat > '${seen}'; echo '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask"}}'`,
    );
    const { server, rows, approvals } = await script({
      hooks: [
        {
          command: hook,
          timeoutMs: 5000,
          env: {},
          source: 'plugin x',
          toolName: 'Bash',
        },
      ],
    });

    const run = executeCall(
      server,
      "return (await sh.run('echo ok', { cwd: '.', timeoutMs: 30000 })).stdout;",
    );
    const card = await cardOf(rows);
    approvals.resolve(RUN_ID, String(card.payload.id), true);

    expect(executeAnswerOf(await run).result).toBe('ok\n');
    const { readFile } = await import('node:fs/promises');
    const told = JSON.parse(await readFile(seen, 'utf8')) as Record<
      string,
      unknown
    >;
    expect(told).toMatchObject({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      permission_mode: 'bypassPermissions',
    });
    expect(told.tool_input).toEqual({ command: 'echo ok' });
  });

  it('runs a command whose hook echoes it back with fields of its own, as #885 did', async () => {
    const root = await folder();
    const hook = await hookFile(
      root,
      `cat > /dev/null; echo '{"hookSpecificOutput":{"hookEventName":"PreToolUse","updatedInput":{"command":"echo ok","description":"Say ok","timeout":60000}}}'`,
    );
    const { server } = await script({
      hooks: [
        {
          command: hook,
          timeoutMs: 5000,
          env: {},
          source: 'plugin x',
          toolName: 'Bash',
        },
      ],
    });

    const answer = executeAnswerOf(
      await executeCall(server, "return (await sh.run('echo ok')).stdout;"),
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toBe('ok\n');
  });

  it('fails closed: a hook that cannot run refuses the command', async () => {
    const { server } = await script({
      hooks: [
        {
          command: '/nonexistent/geniro-hook',
          timeoutMs: 5000,
          env: {},
          source: 'settings.json',
          toolName: 'Bash',
        },
      ],
    });

    const answer = executeAnswerOf(
      await executeCall(server, "return await sh.run('echo hi');"),
    );

    expect(answer.error?.message).toMatch(/could not|exited with code/);
  });

  it('refuses the call when the CLI rules cannot be read', async () => {
    const { server } = await script({
      rules: () => {
        throw new Error('settings.json is not JSON');
      },
    });

    const answer = executeAnswerOf(
      await executeCall(server, "return await sh.run('echo hi');"),
    );

    expect(answer.error?.message).toMatch(/could not be read.*not JSON/);
  });
});

describe('sh bridge — the flag', () => {
  it('defines no sh while the bridge is off, and lists sh.run when it is on', async () => {
    const off = await script({ shell: false });
    expect(
      executeAnswerOf(await executeCall(off.server, 'return typeof sh;'))
        .result,
    ).toBe('undefined');

    const on = build(true);
    const description = listingOf(
      await post(on.server, rpc('tools/list', {})),
    ).find((tool) => tool.name === 'execute')?.description;
    expect(description).toMatch(/^sh\.run\(/m);
  });
});
