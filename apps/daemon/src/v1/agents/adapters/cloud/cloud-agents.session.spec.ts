import type * as timers from 'node:timers/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentKind } from '../../../runs/runs.types';
import {
  FAKE_CLOUD_KEY,
  FakeCloudAgents,
} from '../../__tests__/fake-cloud-agents';
import { type CloudState, newCloudState } from '../../utils/cloud-state';
import type {
  AgentEvent,
  AgentSession,
  AgentTurnHandle,
} from '../adapter.types';
import { CloudAgentsClient } from './cloud-agents.client';
import { cloudAgentSession } from './cloud-agents.session';

vi.mock('node:timers/promises', async (importOriginal) => {
  const real = await importOriginal<typeof timers>();
  return {
    ...real,
    setTimeout: (
      _ms: number,
      value: unknown,
      options: { signal?: AbortSignal },
    ) => real.setTimeout(1, value, options),
  };
});

const PLACE = {
  agent: AgentKind.CursorAgent,
  folder: '/work/shelf',
  repositoryUrl: 'https://github.com/acme/shelf',
  ref: 'main',
};

let cloud: FakeCloudAgents;
let client: CloudAgentsClient;
/** What a chat's rows and its state look like in the database. */
let written: { rows: AgentEvent[]; state: CloudState; opened: string[] };
let live: string;
let connection: boolean[];

beforeEach(async () => {
  cloud = new FakeCloudAgents();
  client = new CloudAgentsClient({
    baseUrl: await cloud.listen(),
    key: async () => FAKE_CLOUD_KEY,
  });
  written = { rows: [], state: newCloudState(PLACE), opened: [] };
  live = '';
  connection = [];
});
afterEach(() => cloud.close());

const LIVE = ['text_delta', 'reasoning_delta'];

function turn(
  prompt: string,
  { attach = false } = {},
): { handle: AgentTurnHandle; session: AgentSession } {
  const session = cloudAgentSession(
    { name: 'Cursor', client },
    {
      state: written.state,
      attach,
      save: async (state) => {
        written.state = state;
      },
      connection: (lost) => connection.push(lost),
      pullRequest: async (url) => {
        written.opened.push(url);
      },
    },
    (input) => input.prompt,
  );
  const handle = session.startTurn({ prompt, cwd: '' }, (event) => {
    if (LIVE.includes(event.type)) {
      live += (event as { text: string }).text;
      return;
    }
    const { cloudState, ...row } = event;
    written.rows.push(row);
    if (cloudState !== undefined) {
      written.state = cloudState;
    }
  })!;
  return { handle, session };
}

const agent = () => [...cloud.agents.values()][0]!;
const kinds = () =>
  written.rows.map(({ type }) => type).filter((type) => type !== 'session');
const ending = () => written.rows.at(-1)!;
const said = () =>
  written.rows.flatMap((row) => (row.type === 'text' ? [row.text] : []));
const posts = () => cloud.requests.filter((asked) => asked.startsWith('POST'));

const answers = () => written.state.deliveries.map(({ answer }) => answer);
/** A turn that has said `One.` and waits, with these messages sent into it. */
async function working(...messages: string[]) {
  const started = turn('@@ say One.\n@@ wait');
  await vi.waitFor(() => expect(live).toBe('One.'));
  messages.forEach((text, index) =>
    started.handle.sendUserMessage({ text, deliveryId: `d-${index}` }),
  );
  return started;
}

const SCRIPT = [
  '@@ think Reading the tests.',
  '@@ say Two of them fail.',
  '@@ tool shell {"command":"npm test"}',
  '@@ say Both are fixed.',
].join('\n');
const ROWS = [
  { type: 'reasoning', text: 'Reading the tests.' },
  { type: 'text', text: 'Two of them fail.' },
  {
    type: 'tool_call',
    id: 'call-2',
    name: 'shell',
    input: { command: 'npm test' },
  },
  {
    type: 'tool_result',
    id: 'call-2',
    name: 'shell',
    result: { output: 'shell is done' },
    isError: false,
  },
  { type: 'text', text: 'Both are fixed.' },
];

describe('a turn in a cloud', () => {
  it('writes what the agent says and does as a turn here would, and what it cost', async () => {
    await turn(`${SCRIPT}\n@@ pr https://github.com/acme/shelf/pull/7`).handle
      .done;

    expect(written.rows).toEqual([
      { type: 'session', sessionId: agent().id },
      ...ROWS,
      expect.objectContaining({
        type: 'turn_complete',
        finalText: 'Both are fixed.',
        usage: expect.objectContaining({ inputTokens: 1200, costUsd: null }),
      }),
    ]);
    expect(live).toBe('Reading the tests.Two of them fail.Both are fixed.');
    expect(written.opened).toEqual(['https://github.com/acme/shelf/pull/7']);
    expect(written.state).toMatchObject({
      branch: 'cursor/shelf-1',
      openCalls: [],
      outcome: null,
    });
  });

  it('has every row once however often the stream is cut', async () => {
    cloud.letterMs = 2;
    const { handle } = turn(SCRIPT);
    const cuts = setInterval(() => cloud.cut(), 9);
    try {
      await handle.done;
    } finally {
      clearInterval(cuts);
    }

    expect(
      cloud.requests.filter((asked) => asked.endsWith('/stream')).length,
    ).toBeGreaterThan(2);
    expect(written.rows.slice(1, -1)).toEqual(ROWS);
    expect(live).toBe('Reading the tests.Two of them fail.Both are fixed.');
    expect(ending().type).toBe('turn_complete');
  });

  it('is left at work when Geniro quits, and found again with nothing sent, lost or repeated', async () => {
    const first = turn(`${SCRIPT}\n@@ wait\n@@ say And merged.`);
    await vi.waitFor(() => expect(live).toContain('Both are fixed.'));
    first.handle.detach!();
    await first.handle.done;

    expect(first.handle.detached).toBe(true);
    expect(agent().runs[0]!.status).toBe('RUNNING');
    expect(kinds()).toEqual(ROWS.slice(0, -1).map(({ type }) => type));

    const second = turn('', { attach: true });
    cloud.release();
    await second.handle.done;

    expect(
      written.rows.filter(({ type }) => type !== 'session').slice(0, -1),
    ).toEqual([
      ...ROWS.slice(0, -1),
      { type: 'text', text: 'Both are fixed.And merged.' },
    ]);
    expect(ending().type).toBe('turn_complete');
    expect(posts()).toEqual(['POST /v1/agents']);
  });

  it.each([undefined, 'shutdown'] as const)(
    'works on when its session is closed for another reason than Stop (%s)',
    async (cause) => {
      const { handle, session } = turn('@@ wait');
      await vi.waitFor(() => expect(agent().runs).toHaveLength(1));
      session.close(cause);
      await handle.done;
      expect(agent().runs[0]!.status).toBe('RUNNING');
    },
  );

  it('is stopped in the cloud by Stop, a Stop pressed while it was being started too', async () => {
    const running = turn('@@ say Working.\n@@ wait');
    await vi.waitFor(() => expect(live).toBe('Working.'));
    running.handle.cancel();
    running.session.close('user-stop');
    await running.handle.done;
    expect(agent().runs[0]!.status).toBe('CANCELLED');
    expect(kinds()).toEqual(['text', 'turn_cancelled']);

    written.state = newCloudState(PLACE);
    const starting = turn('@@ wait');
    starting.handle.cancel();
    await starting.handle.done;
    expect([...cloud.agents.values()][1]!.runs[0]!.status).toBe('CANCELLED');
    expect(ending().type).toBe('turn_cancelled');
  });

  it('asks for a stop nobody confirmed again, and sends nothing else', async () => {
    const first = turn('@@ say One.\n@@ wait');
    await vi.waitFor(() => expect(live).toBe('One.'));
    first.handle.detach!();
    await first.handle.done;
    written.state = {
      ...written.state,
      stopping: true,
      outcome: 'not-confirmed',
    };
    await turn('', { attach: true }).handle.done;
    expect(agent().runs[0]!.status).toBe('CANCELLED');
    expect(written.state).toMatchObject({ stopping: false, outcome: null });
    expect(posts()).toHaveLength(2);
  });

  it('starts one agent when the answer to its start is lost', async () => {
    cloud.loseAnswerTo = /^POST \/v1\/agents$/;
    await turn('Hello').handle.done;
    expect(cloud.agents.size).toBe(1);
    expect(agent().runs).toHaveLength(1);
    expect(said()).toEqual(['You said: Hello']);
  });

  it('never sends a message twice when its answer is lost: found if it arrived, not confirmed if not', async () => {
    await turn('Hello').handle.done;
    cloud.loseAnswerTo = /^POST .*runs$/;
    await turn('Again').handle.done;
    expect(agent().runs).toHaveLength(2);
    expect(said()).toEqual(['You said: Hello', 'You said: Again']);

    cloud.offline = /^POST .*runs$/;
    await turn('Third').handle.done;
    expect(posts().filter((asked) => asked.endsWith('/runs'))).toHaveLength(2);
    expect(kinds().slice(-2)).toEqual(['notice', 'turn_cancelled']);
    expect(written.state.outcome).toBe('not-confirmed');

    cloud.offline = null;
    await turn('Fourth').handle.done;
    expect(said().at(-1)).toBe('You said: Fourth');
    expect(written.state.outcome).toBeNull();
  });

  it('carries a message into the run, and goes on with the run of one the cloud put behind it', async () => {
    const { handle } = turn('@@ say One.\n@@ wait');
    await vi.waitFor(() => expect(live).toBe('One.'));
    expect(handle.sendUserMessage({ text: 'Use tabs' })).toBe(true);
    expect(handle.sendUserMessage({ text: '@@ behind Two.' })).toBe(true);
    await vi.waitFor(() => expect(answers()).toContain('queued'));
    cloud.release();
    await handle.done;

    expect(agent().steered).toEqual(['Use tabs']);
    expect(said()).toEqual(['One.', 'Two.']);
    expect(kinds().filter((kind) => kind === 'turn_complete')).toHaveLength(1);
  });

  it('counts what each run of the turn used and opened, once each when Geniro is restarted between them', async () => {
    const pullRequest = 'https://github.com/acme/shelf/pull/7';
    const first = turn(`@@ say One.\n@@ wait\n@@ pr ${pullRequest}`);
    await vi.waitFor(() => expect(live).toBe('One.'));
    first.handle.sendUserMessage({ text: '@@ behind Two.' });
    await vi.waitFor(() => expect(answers()).toContain('queued'));
    cloud.hold = /usage$/;
    cloud.release();
    await vi.waitFor(() => expect(cloud.requests.at(-1)).toMatch(/usage$/));
    first.handle.detach!();
    await first.handle.done;
    cloud.hold = null;

    await turn('', { attach: true }).handle.done;
    expect(said()).toEqual(['One.', 'Two.']);
    expect(new Set(written.opened)).toEqual(new Set([pullRequest]));
    expect(ending()).toMatchObject({
      type: 'turn_complete',
      usage: { inputTokens: 2_400, outputTokens: 680, durationMs: 2_000 },
    });

    await turn('Again').handle.done;
    expect(ending()).toMatchObject({ usage: { inputTokens: 1_200 } });
  });

  it('gives a refused message back, and says of an unclear one that it may have arrived', async () => {
    const { handle } = turn('@@ say One.\n@@ wait');
    await vi.waitFor(() => expect(live).toBe('One.'));
    cloud.steering = false;
    handle.sendUserMessage({ text: 'Use tabs', deliveryId: 'd-1' });
    await vi.waitFor(() =>
      expect(ending()).toEqual({
        type: 'follow_up_dropped',
        deliveryIds: ['d-1'],
        reason: 'Steering is not enabled',
      }),
    );
    cloud.release();
    await handle.done;
    expect(ending().type).toBe('turn_complete');
  });

  it.each([
    ['that arrived in the run', 'Use spaces', ['One.']],
    ['that was put behind it', '@@ behind Two.', ['One.', 'Two.']],
  ])(
    'ends as not confirmed, or on its answer, after a message %s and lost its reply',
    async (_name, text, rows) => {
      cloud.loseAnswerTo = /^POST .*runs$/;
      const { handle } = await working(text);
      await vi.waitFor(() => expect(answers()).toEqual(['unclear']));
      await vi.waitFor(() => expect(ending().type).toBe('notice'));
      cloud.release();
      await handle.done;
      expect(said()).toEqual(rows);
      expect(ending()).toMatchObject(
        rows.length === 1
          ? { type: 'turn_cancelled', outcome: 'not-confirmed' }
          : { type: 'turn_complete' },
      );
      expect(posts().filter((asked) => asked.endsWith('/runs'))).toHaveLength(
        1,
      );
    },
  );

  it('never passes the run before for the answer to a message the cloud took and has not begun', async () => {
    cloud.queueStands = true;
    const { handle } = await working('@@ behind Two.');
    await vi.waitFor(() => expect(answers()).toEqual(['queued']));
    cloud.release();
    await handle.done;
    expect(said()).toEqual(['One.']);
    expect(ending()).toMatchObject({
      type: 'turn_cancelled',
      outcome: 'not-confirmed',
      usage: { inputTokens: 1_200 },
    });
    expect(written.state).toMatchObject({
      outcome: 'not-confirmed',
      deliveries: [],
    });
    expect(posts()).toHaveLength(2);
  });

  it('waits for the run of every message, whoever sent it, also over a restart', async () => {
    const first = await working('@@ behind Two.', '@@ behind Three.');
    await vi.waitFor(() => expect(answers()).toEqual(['queued', 'queued']));
    first.handle.detach!();
    await first.handle.done;
    cloud.release();
    await turn('', { attach: true }).handle.done;
    expect(said()).toEqual(['One.', 'Two.', 'Three.']);
    expect(ending()).toMatchObject({
      type: 'turn_complete',
      usage: { inputTokens: 3_600 },
    });
    expect(posts()).toHaveLength(3);
  });

  it('goes on with the run that took a message its own ended too early for', async () => {
    const { handle } = await working('@@ late Two.');
    await vi.waitFor(() => expect(answers()).toEqual(['steered']));
    cloud.release();
    await handle.done;
    expect(said()).toEqual(['One.', 'Two.']);
  });

  it('stops the run of a message that was waiting too', async () => {
    const { handle } = await working('@@ late Two.\n@@ wait');
    await vi.waitFor(() => expect(answers()).toEqual(['steered']));
    handle.cancel();
    await handle.done;
    expect(agent().runs.map(({ status }) => status)).toEqual([
      'CANCELLED',
      'CANCELLED',
    ]);
    expect(ending().type).toBe('turn_cancelled');
    expect(written.state.outcome).toBeNull();
  });

  it('tells how a run ended once its stream is no longer kept, and that steps are missing', async () => {
    const first = turn('@@ wait\n@@ tool shell {}\n@@ say Merged.');
    await vi.waitFor(() => expect(written.state.runId).not.toBeNull());
    first.handle.detach!();
    await first.handle.done;
    cloud.expired = true;
    cloud.release();
    await turn('', { attach: true }).handle.done;

    expect(kinds()).toEqual(['notice', 'text', 'turn_complete']);
    expect(said()).toEqual(['Merged.']);
  });

  it('does not fail while the cloud cannot be reached, and says that it reconnects', async () => {
    const { handle } = turn('@@ say One.\n@@ wait');
    await vi.waitFor(() => expect(live).toBe('One.'));
    cloud.offline = /./;
    cloud.cut();
    await vi.waitFor(() => expect(connection).toEqual([true]));
    cloud.release();
    cloud.offline = null;
    await handle.done;
    expect(connection).toEqual([true, false]);
    expect(kinds()).toEqual(['text', 'turn_complete']);
  });

  it('fails with what the cloud said when it refuses, and starts on another try', async () => {
    cloud.limit = 0;
    await turn('Hello').handle.done;
    expect(ending()).toMatchObject({
      type: 'error',
      message: expect.stringContaining('about 10 minutes'),
      detail: { cliMessage: 'Too many agents are active', httpStatus: 400 },
    });
    cloud.limit = Infinity;
    await turn('Hello').handle.done;
    expect(ending().type).toBe('turn_complete');

    await turn('@@ fail').handle.done;
    expect(ending()).toMatchObject({
      type: 'error',
      detail: { code: 'ERROR' },
    });
  });
});
