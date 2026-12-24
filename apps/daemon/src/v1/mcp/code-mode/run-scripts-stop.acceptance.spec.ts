import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import { RunScripts } from '../../agents/services/run-scripts.registry';
import {
  buildExecuteServer,
  executeAnswerOf,
  executeCall,
  lendSink,
  NO_TOOL_FLAGS,
  RUN_ID,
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

async function script(toolCallDeadlineMs?: number) {
  const root = await mkdtemp(join(tmpdir(), 'run-scripts-stop-'));
  made.push(root);
  const modes = new GeniroToolsModeService();
  modes.set('code', { files: false, shell: true });
  const runScripts = new RunScripts();
  const built = buildExecuteServer(
    sandbox,
    modes,
    [],
    undefined,
    NO_TOOL_FLAGS,
    runScripts,
  );
  const sink = lendSink(built.codeMode, {
    mode: 'auto',
    folder: root,
    ...(toolCallDeadlineMs === undefined ? {} : { toolCallDeadlineMs }),
  });
  return { ...built, ...sink, runScripts };
}

describe('an archive or delete stops the run’s scripts', () => {
  it('ends the sh.run command a handed-back script still waits on', async () => {
    const { server, deliverLater, runScripts } = await script(250);

    const answer = executeAnswerOf(
      await executeCall(server, "return await sh.run('sleep 60');"),
    );
    expect(answer.error?.kind).toBe('waiting');

    runScripts.abortRun(RUN_ID);
    const delivered = await waitFor(
      () => deliverLater.mock.calls[0],
      'the stopped command’s late result',
    );

    // A command that ran out on its own would report exit code 0.
    expect(delivered[1]).toContain('"exitCode":null');
  });

  it('ends the sh.run command of a script still running, and the script answers', async () => {
    const { server, rows, runScripts } = await script();

    const answering = executeCall(server, "return await sh.run('sleep 60');");
    await waitFor(
      () =>
        rows.find(
          (row) => row.kind === 'tool_call' && row.payload.name === 'Bash',
        ),
      'the command’s row',
    );
    runScripts.abortRun(RUN_ID);

    // A script that waited its command out would answer with a result.
    expect(executeAnswerOf(await answering).error).toMatchObject({
      kind: 'cancelled',
    });
  });

  it('leaves another run’s scripts running', async () => {
    const { server, rows, runScripts } = await script();

    const answering = executeCall(
      server,
      "return await sh.run('sleep 1; echo done');",
    );
    await waitFor(
      () =>
        rows.find(
          (row) => row.kind === 'tool_call' && row.payload.name === 'Bash',
        ),
      'the command’s row',
    );
    runScripts.abortRun('another-run');

    const result = executeAnswerOf(await answering).result as {
      exitCode: number | null;
      stdout: string;
    };
    expect(result).toMatchObject({ exitCode: 0, stdout: 'done\n' });
  });
});
