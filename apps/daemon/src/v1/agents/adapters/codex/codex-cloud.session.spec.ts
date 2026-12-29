import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentKind } from '../../../runs/runs.types';
import { writeFakeCodex } from '../../__tests__/fake-codex-cloud';
import { type CloudState, newCloudState } from '../../utils/cloud-state';
import type { AgentEvent, AgentTurnInput } from '../adapter.types';
import { CodexAdapter } from './codex.adapter';
import { codexCloudSession } from './codex-cloud.session';

const THREAD = '019c0000-0000-7000-8000-000000000001';

let dir: string;
let command: string;
let rows: AgentEvent[];
let state: CloudState;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'geniro-codex-cloud-'));
  command = writeFakeCodex(dir);
  rows = [];
  state = newCloudState({
    agent: AgentKind.Codex,
    folder: dir,
    repositoryUrl: 'https://github.com/acme/shelf',
    ref: 'main',
  });
});

function turn(
  prompt: string,
  more: Partial<AgentTurnInput> = {},
  attach = false,
) {
  const session = codexCloudSession(
    { command, env: {}, promptText: (input) => input.prompt },
    {
      state,
      attach,
      save: async (next) => {
        state = next;
      },
      connection: () => undefined,
      pullRequest: async () => undefined,
    },
  );
  const handle = session.startTurn({ prompt, cwd: dir, ...more }, (event) => {
    const { cloudState, ...row } = event;
    rows.push(row);
    state = cloudState ?? state;
  })!;
  return { handle, session };
}

const log = () =>
  existsSync(join(dir, 'log'))
    ? readFileSync(join(dir, 'log'), 'utf8').trim().split('\n')
    : [];
const signals = () => log().filter((line) => line.startsWith('SIG'));
const started = () =>
  log().flatMap((line) =>
    line.startsWith('{')
      ? [JSON.parse(line) as { args: string[]; prompt: string }]
      : [],
  );
const kinds = () => rows.map(({ type }) => type);

describe('a turn of codex in its cloud', () => {
  it('writes the rows a turn here makes, with the conversation kept ahead of them', async () => {
    const { handle } = turn('@@ run npm test\n@@ say Fixed.', {
      model: 'gpt-6-codex',
      images: [{ path: '/tmp/a.png', mediaType: 'image/png' }],
    });
    await handle.done;

    expect(kinds()).toEqual([
      'session',
      'tool_call',
      'tool_result',
      'tool_call',
      'tool_result',
      'text',
      'turn_complete',
    ]);
    expect(rows[0]).toEqual({ type: 'session', sessionId: THREAD });
    expect(rows[1]).toMatchObject({ input: { command: 'npm test' } });
    expect(rows[2]).toMatchObject({ result: 'ok\n', isError: false });
    expect(rows[3]).toMatchObject({ input: { paths: ['src/a.ts'] } });
    expect(rows.at(-1)).toMatchObject({
      finalText: 'Fixed.',
      usage: { inputTokens: 500, cacheReadTokens: 400, outputTokens: 70 },
    });
    expect(state).toMatchObject({ agentId: THREAD, sending: false });
    expect(started()[0]!.args).toEqual([
      'exec',
      '--cloud',
      '-m',
      'gpt-6-codex',
      '-i',
      '/tmp/a.png',
      '--json',
      '-',
    ]);
  });

  it('goes on in the same conversation, whose calls are told apart from the turn before', async () => {
    await turn('@@ run one').handle.done;
    await turn('@@ run two').handle.done;
    expect(started()[1]!.args).toEqual([
      'exec',
      'resume',
      '--cloud',
      THREAD,
      '--json',
      '-',
    ]);
    const calls = rows.flatMap((row) =>
      row.type === 'tool_call' ? [row.id] : [],
    );
    expect(new Set(calls).size).toBe(4);
  });

  it('is stopped by one SIGINT and no other signal', async () => {
    const { handle, session } = turn('@@ say One.\n@@ wait');
    await vi.waitFor(() => expect(kinds()).toContain('text'));
    handle.cancel();
    handle.cancel();
    session.close('user-stop');
    session.close();
    await session.closed;

    expect(signals()).toEqual(['SIGINT']);
    expect(kinds().at(-1)).toBe('turn_cancelled');
    expect(state.outcome).toBeNull();
  });

  it('does not take a lost connection for a stop the cloud confirmed', async () => {
    const { handle } = turn('@@ say One.\n@@ cut');
    await vi.waitFor(() => expect(kinds()).toContain('text'));
    handle.cancel();
    await handle.done;
    expect(signals()).toEqual(['SIGINT']);
    expect(state.outcome).toBe('not-confirmed');
    expect(state).toMatchObject({
      stopping: true,
      url: expect.stringMatching(/^https:/),
    });
    expect(kinds().slice(-2)).toEqual(['notice', 'turn_cancelled']);
  });

  it('says that a stop was not confirmed when codex gives no answer to it', async () => {
    const { handle } = turn('@@ say One.\n@@ deaf');
    await vi.waitFor(() => expect(kinds()).toContain('text'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      handle.cancel();
      await vi.advanceTimersByTimeAsync(29_000);
      expect(state.outcome).toBeNull();
      await vi.advanceTimersByTimeAsync(1_000);
    } finally {
      vi.useRealTimers();
    }
    await handle.done;
    expect(state.outcome).toBe('not-confirmed');
    expect(kinds().slice(-2)).toEqual(['notice', 'turn_cancelled']);
  });

  it('leaves the agent at work when Geniro quits, and says at the next start that its end is unknown', async () => {
    const { handle, session } = turn('@@ say One.\n@@ wait');
    await vi.waitFor(() => expect(kinds()).toContain('text'));
    handle.detach!();
    await handle.done;
    await session.closed;
    expect(signals()).toEqual(['SIGTERM']);
    expect(handle.detached).toBe(true);
    expect(kinds()).toEqual(['session', 'text']);

    await turn('', {}, true).handle.done;
    expect(state.outcome).toBe('unknown');
    expect(kinds().slice(-2)).toEqual(['notice', 'turn_cancelled']);
    expect(started()).toHaveLength(1);

    writeFileSync(join(dir, 'release'), '');
    await turn('Go on').handle.done;
    expect(started()[1]!.args).toContain(THREAD);
    expect(state.outcome).toBeNull();
  });

  it.each([
    ['ask', 'asked', []],
    ['drop', 'unknown', ['notice']],
    ['unsure', 'not-confirmed', ['notice']],
  ])('is no failure when codex leaves on %s', async (step, outcome, said) => {
    await turn(`@@ ${step}`).handle.done;
    expect(state.outcome).toBe(outcome);
    expect(
      kinds().filter((kind) => kind === 'notice' || kind === 'error'),
    ).toEqual(said);
    expect(kinds().at(-1)).toBe('turn_cancelled');
    expect(started()).toHaveLength(1);
  });

  it('goes on in the conversation codex named in its last words, and opens no second one', async () => {
    await turn('@@ unsure').handle.done;
    await turn('Go on').handle.done;
    expect(started()[1]!.args.slice(0, 4)).toEqual([
      'exec',
      'resume',
      '--cloud',
      THREAD,
    ]);
  });

  it('says so when it has to open another conversation, not knowing the first', async () => {
    await turn('', {}, true).handle.done;
    expect(state).toMatchObject({ agentId: null, outcome: 'unknown' });
    rows = [];
    await turn('Go on').handle.done;
    expect(rows[0]).toMatchObject({ type: 'notice', severity: 'warning' });
    expect(started()[0]!.args.slice(0, 2)).toEqual(['exec', '--cloud']);
  });

  it.each([
    ['busy', 'still working'],
    ['fail', 'The plan has no cloud'],
  ])('fails with its reason on %s', async (step, words) => {
    await turn(`@@ ${step}`).handle.done;
    expect(rows.at(-1)).toMatchObject({
      type: 'error',
      message: expect.stringContaining(words),
    });
    expect(state.outcome).toBeNull();
  });
});

describe('what keeps a chat out of the Codex cloud', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['0.174.9', 'ChatGPT', 'Update Codex to 0.175.0 or later'],
    ['0.177.4', 'an API key', 'Sign in with ChatGPT'],
    ['0.177.4', 'ChatGPT', null],
  ])(
    'is told of codex %s signed in with %s',
    async (version, login, reason) => {
      const path = join(dir, 'other-codex');
      writeFileSync(
        path,
        `#!/bin/sh\ncase "$*" in\n  *--version*) echo 'codex-cli ${version}' ;;\n  *) echo 'Logged in using ${login}' ;;\nesac\n`,
      );
      chmodSync(path, 0o755);
      vi.stubEnv('GENIRO_CLI_PATHS', JSON.stringify({ codex: path }));

      expect(await new CodexAdapter().cloudUnavailableReason(null)).toBe(
        reason,
      );
    },
  );
});
