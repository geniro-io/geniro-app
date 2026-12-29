import type * as fs from 'node:fs';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A `codex` whose cloud is a folder: `codex exec --cloud --json` as
 * rust-v0.177.4 prints it. The prompt's own lines are the agent's script:
 *
 *   @@ say Done.          says it
 *   @@ run npm test       runs a command
 *   @@ wait               works until the file `release` appears in the folder
 *   @@ ask                asks a question, which ends the command
 *   @@ drop | @@ unsure   loses the connection, or the answer to the message
 *   @@ busy | @@ fail     is still working, or fails
 *   @@ deaf | @@ cut      does not answer a stop, or loses the connection over it
 *
 * Every start and signal is a line of `log` there. A profile with a file
 * `api-key` in it is signed in without ChatGPT.
 */
export function writeFakeCodex(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'codex');
  const script = join(dir, 'codex.cjs');
  writeFileSync(script, `(${fakeCodex.toString()})(${JSON.stringify(dir)});\n`);
  // A shebang cannot name a runtime whose path has a space in it.
  writeFileSync(
    path,
    `#!/bin/sh\nexec env ELECTRON_RUN_AS_NODE=1 '${process.execPath}' '${script}' "$@"\n`,
  );
  chmodSync(path, 0o755);
  return path;
}

function fakeCodex(dir: string): void {
  /* eslint-disable @typescript-eslint/no-require-imports -- runs as a script of its own. */
  const { appendFileSync, existsSync, readFileSync } =
    require('node:fs') as typeof fs;
  const args = process.argv.slice(2);
  const log = (words: string): void =>
    appendFileSync(`${dir}/log`, `${words}\n`);
  if (args.includes('--version')) {
    process.stdout.write('codex-cli 0.177.4\n');
    return;
  }
  if (args[0] === 'login' && args[1] === 'status') {
    const home = process.env.CODEX_HOME ?? dir;
    process.stdout.write(
      `Logged in using ${existsSync(`${home}/api-key`) ? 'an API key' : 'ChatGPT'}\n`,
    );
    return;
  }
  if (args[0] !== 'exec') {
    process.exit(1);
  }
  const prompt = readFileSync(0, 'utf8');
  log(JSON.stringify({ args, cwd: process.cwd(), prompt }));
  const print = (line: object): void => {
    process.stdout.write(`${JSON.stringify(line)}\n`);
  };
  const quit = (words: string): never => {
    process.stderr.write(`${words}\n`);
    process.exit(1);
  };
  const thread =
    args[1] === 'resume' ? args[3]! : '019c0000-0000-7000-8000-000000000001';
  let deaf = false;
  let cut = false;
  process.on('SIGINT', () => {
    log('SIGINT');
    if (cut) {
      quit('Error: app-server disconnected: the socket closed');
    }
    if (!deaf) {
      setTimeout(() => process.exit(1), 20);
    }
  });
  process.on('SIGTERM', () => {
    log('SIGTERM');
    process.exit(143);
  });
  const script = prompt.match(/^@@ .*$/gm) ?? [
    `@@ say You said: ${prompt.trim().split('\n').at(-1)}`,
  ];
  if (script.includes('@@ busy')) {
    quit('Error: remote thread already has an active turn');
  }
  if (script.includes('@@ unsure')) {
    quit(
      `Error: Check Cloud thread ${thread} (message m-1) before retrying submission`,
    );
  }
  print({ type: 'thread.started', thread_id: thread });
  print({ type: 'turn.started' });
  let items = 0;
  const step = (): void => {
    const line = script.shift();
    if (line === undefined) {
      print({
        type: 'turn.completed',
        usage: {
          input_tokens: 900,
          cached_input_tokens: 400,
          output_tokens: 70,
        },
      });
      return process.exit(0);
    }
    const [, verb, rest = ''] = /^@@ (\S+) ?(.*)$/.exec(line)!;
    const id = `item_${items}`;
    items += 1;
    if (verb === 'say') {
      print({
        type: 'item.completed',
        item: { id, type: 'agent_message', text: rest },
      });
    } else if (verb === 'run') {
      const item = { id, type: 'command_execution', command: rest };
      print({
        type: 'item.started',
        item: { ...item, aggregated_output: '', status: 'in_progress' },
      });
      print({
        type: 'item.completed',
        item: {
          ...item,
          aggregated_output: 'ok\n',
          exit_code: 0,
          status: 'completed',
        },
      });
      print({
        type: 'item.completed',
        item: {
          id: `${id}_change`,
          type: 'file_change',
          changes: [{ path: 'src/a.ts', kind: 'update' }],
          status: 'completed',
        },
      });
      print({ type: 'item.completed', item: { id, type: 'from_the_future' } });
    } else if (verb === 'ask') {
      quit(
        `Error: Cloud thread ${thread} is waiting for approval or user input. Open it in an interactive client to continue.`,
      );
    } else if (verb === 'drop') {
      quit('Error: app-server disconnected before turn completion');
    } else if (verb === 'fail') {
      print({
        type: 'turn.failed',
        error: { message: 'The plan has no cloud' },
      });
      quit('Error: The plan has no cloud');
    } else if (verb === 'wait' || verb === 'deaf' || verb === 'cut') {
      deaf = verb === 'deaf';
      cut = verb === 'cut';
      const poll = setInterval(() => {
        if (existsSync(`${dir}/release`)) {
          clearInterval(poll);
          step();
        }
      }, 10);
      return;
    }
    setImmediate(step);
  };
  step();
}
