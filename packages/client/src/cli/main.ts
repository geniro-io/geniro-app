#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { text } from 'node:stream/consumers';

import { loginStore } from './login-store.js';
import { runCli } from './run.js';

const { stdin, stdout, stderr } = process;
const leaving = new AbortController();
// Once: a second Ctrl+C ends a command that does not get away by itself.
process.once('SIGINT', () => leaving.abort());

/** A terminal line; Ctrl+C there leaves the command as it does anywhere else. */
async function askLine(question: string, seen: boolean): Promise<string> {
  const lines = createInterface({
    input: stdin,
    output: seen
      ? stderr
      : new Writable({ write: (_chunk, _encoding, done) => done() }),
    terminal: true,
  });
  lines.once('SIGINT', () => leaving.abort());
  if (!seen) {
    stderr.write(question);
  }
  try {
    return await lines
      .question(seen ? question : '', { signal: leaving.signal })
      .catch(() => '');
  } finally {
    lines.close();
    if (!seen) {
      stderr.write('\n');
    }
  }
}

process.exitCode = await runCli(process.argv.slice(2), {
  out: (words) => stdout.write(words),
  note: (words) => stderr.write(words),
  readKey: () => (stdin.isTTY ? askLine('Access key: ', false) : text(stdin)),
  ask:
    stdin.isTTY && stderr.isTTY ? (question) => askLine(question, true) : null,
  left: leaving.signal,
  logins: loginStore(),
});
// Keep-alive connections would hold the process for some seconds more.
stdout.write('', () => process.exit());
