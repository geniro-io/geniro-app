import { randomUUID } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { withHeartbeatLimit } from '../../../vitest.test-limit';
import {
  afterAllDaemon,
  beforeAllDaemon,
  BOOT_TIMEOUT_MS,
  bootDaemon,
  type BootedDaemon,
  STOP_TIMEOUT_MS,
  stopDaemon,
} from './__tests__/boot-daemon';
import { writeScriptedClaude } from './v1/external-api/__tests__/scripted-claude';

/** Chats for programs, over the real daemon as the gate reaches it: the launch token and a key it has checked. */

const KEY = { id: randomUUID(), name: 'CI', right: 'run' };
const READER = { id: randomUUID(), name: 'Dashboard', right: 'read' };

interface Reply {
  status: number;
  body: any;
}
interface Frame {
  id: string | null;
  event: string;
  data: any;
}

let root: string;
let daemon: BootedDaemon;
let shelf: string;

async function call(
  method: string,
  path: string,
  {
    body,
    key = KEY,
    number,
  }: { body?: unknown; key?: object | null; number?: string } = {},
): Promise<Reply> {
  const { info } = daemon;
  const response = await fetch(`http://${info.host}:${info.port}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${info.token}`,
      ...(key === null
        ? {}
        : {
            'x-geniro-key': Buffer.from(JSON.stringify(key)).toString(
              'base64url',
            ),
          }),
      ...(number === undefined ? {} : { 'idempotency-key': number }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text === '' ? null : JSON.parse(text),
  };
}

const start = (body: object, number: string = randomUUID()): Promise<Reply> =>
  call('POST', '/api/v1/chats', { body, number });

const idsOf = (page: Reply): string[] =>
  (page.body.chats as { id: string }[]).map(({ id }) => id);

/** Reads frames until `enough` says so, then hangs up. */
async function follow(
  id: string,
  enough: (frames: Frame[]) => boolean,
  after?: string | null,
): Promise<Frame[]> {
  const { info } = daemon;
  const response = await fetch(
    `http://${info.host}:${info.port}/api/v1/chats/${id}/events`,
    {
      headers: {
        authorization: `Bearer ${info.token}`,
        'x-geniro-key': Buffer.from(JSON.stringify(READER)).toString(
          'base64url',
        ),
        ...(after === null || after === undefined
          ? {}
          : { 'last-event-id': after }),
      },
    },
  );
  expect(response.status).toBe(200);
  const frames: Frame[] = [];
  let rest = '';
  const decoder = new TextDecoder();
  for await (const chunk of response.body!) {
    rest += decoder.decode(chunk, { stream: true });
    const blocks = rest.split('\n\n');
    rest = blocks.pop()!;
    for (const block of blocks) {
      const field = (name: string): string | null =>
        new RegExp(`^${name}: (.*)$`, 'm').exec(block)?.[1] ?? null;
      const event = field('event');
      if (event !== null) {
        frames.push({
          id: field('id'),
          event,
          data: JSON.parse(field('data')!),
        });
      }
      if (enough(frames)) {
        return frames;
      }
    }
  }
  return frames;
}

/** A settled state after the first frame, which only says how the chat stood at the start. */
const ended = (frames: Frame[]): boolean =>
  frames.length > 1 &&
  frames.at(-1)!.event === 'state' &&
  !['running', 'waiting'].includes(frames.at(-1)!.data.status);
const waits = (frames: Frame[]): boolean =>
  frames.at(-1)?.event === 'state' && frames.at(-1)!.data.status === 'waiting';

const boot = async (): Promise<void> => {
  daemon = await bootDaemon(join(root, 'profile'), {
    GENIRO_CLI_PATHS: JSON.stringify({
      claude: join(root, 'claude'),
      codex: '/usr/bin/false',
      'cursor-agent': '/usr/bin/false',
      grok: '/usr/bin/false',
    }),
  });
};
const REBOOT_LIMIT_MS = BOOT_TIMEOUT_MS + 2 * STOP_TIMEOUT_MS;
const reboot = async (): Promise<void> => {
  await stopDaemon(daemon.child);
  await boot();
};
const prompts = (): string[] =>
  readFileSync(join(root, 'prompts.log'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as string);

beforeAllDaemon(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-external-')));
  for (const folder of ['profile', 'shelf', 'pantry']) {
    mkdirSync(join(root, folder));
  }
  writeFileSync(join(root, 'prompts.log'), '');
  writeScriptedClaude(join(root, 'claude'), join(root, 'prompts.log'));
  await boot();
  const project = async (name: string): Promise<string> => {
    const created = await call('POST', '/v1/projects', {
      body: { name, folder: join(root, name.toLowerCase()) },
      key: null,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    return created.body.id as string;
  };
  shelf = await project('Shelf');
  await project('Pantry');
  const agent = await call('POST', '/v1/agent-library', {
    body: {
      agent: { name: 'Linus', agent: 'claude', approval: 'ask' },
      projectId: shelf,
    },
    key: null,
  });
  expect(agent.status, JSON.stringify(agent.body)).toBe(201);
});

afterAllDaemon(async () => {
  await stopDaemon(daemon.child);
  rmSync(root, { recursive: true, force: true });
});

describe('chats for programs', () => {
  it.each([
    ['a saved agent', { agent: 'Linus' }, { id: 'linus', name: 'Linus' }],
    [
      'an agent CLI',
      { agent: 'claude', project: 'shelf' },
      { id: 'claude', name: 'Claude' },
    ],
  ])(
    'starts a chat with %s and tells what is said in it',
    async (_what, asked, agent) => {
      const started = await start({ ...asked, message: 'Hello' });
      expect(started.status, JSON.stringify(started.body)).toBe(201);
      expect(started.body).toMatchObject({
        agent,
        project: { id: shelf, name: 'Shelf' },
      });

      const frames = await follow(started.body.id, ended);

      expect(frames[0]!.event).toBe('state');
      expect(frames.filter(({ event }) => event !== 'state')).toEqual([
        {
          id: expect.any(String),
          event: 'message',
          data: { role: 'user', text: 'Hello' },
        },
        {
          id: expect.any(String),
          event: 'message',
          data: { role: 'assistant', text: 'You said: Hello' },
        },
        { id: expect.any(String), event: 'done', data: {} },
      ]);
      expect(frames.at(-1)!.data).toEqual({ status: 'completed', waiting: [] });
      const read = await call('GET', `/api/v1/chats/${started.body.id}`, {
        key: READER,
      });
      expect(
        (
          read.body.events as { seq: number; event: string; data: unknown }[]
        ).map(({ seq, event, data }) => ({
          id: String(seq),
          event,
          data,
        })),
      ).toEqual(frames.filter(({ event }) => event !== 'state'));
      expect(read.body.next).toBeNull();
      const shown = await call('GET', '/v1/chats?scope=all', { key: null });
      const listed = [
        ...shown.body,
        ...(await call('GET', '/v1/teams/runs?scope=all', { key: null })).body,
      ].find(({ id }: any) => id === started.body.id);
      expect(listed.startedWith).toBe('CI');
    },
  );

  it(
    'gives the same chat and one first message to a request repeated, a restart between',
    withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
      const number = randomUUID();
      const body = {
        agent: 'claude',
        project: shelf,
        message: `Once ${number}`,
      };
      const [first, together] = await Promise.all([
        start(body, number),
        start(body, number),
      ]);
      expect([first.status, together.status].sort()).toEqual([200, 201]);
      await follow(first.body.id, ended);

      await reboot();
      const again = await start(body, number);

      expect(again.status).toBe(200);
      expect(again.body.id).toBe(first.body.id);
      expect(
        prompts().filter((prompt) => prompt.includes(number)),
      ).toHaveLength(1);
      expect(await start({ ...body, message: 'Other' }, number)).toEqual({
        status: 409,
        body: {
          error: {
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: expect.any(String),
          },
        },
      });
    }),
    Infinity,
  );

  it('gives every event once to a reader cut off after each of them', async () => {
    const { body } = await start({ agent: 'linus', message: 'RUN npm test' });
    await follow(body.id, waits);
    await call('POST', `/api/v1/chats/${body.id}/stop`, { body: {} });
    const whole = (await follow(body.id, ended)).filter(
      ({ id }) => id !== null,
    );

    const pieces: Frame[] = [];
    for (;;) {
      const frames = await follow(
        body.id,
        (seen) => ended(seen) || seen.some(({ id }) => id !== null),
        pieces.at(-1)?.id ?? null,
      );
      const [event] = frames.filter(({ id }) => id !== null);
      if (event === undefined) {
        break;
      }
      pieces.push(event);
    }

    expect(pieces).toEqual(whole);
    expect(whole.map(({ event }) => event)).toEqual([
      'message',
      'tool',
      'approval',
      'stopped',
    ]);
  });

  it(
    'answers a question, takes the same answer again after a restart and refuses another',
    withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
      const { body } = await start({ agent: 'linus', message: 'ASK' });
      const asked = await follow(body.id, waits);
      const [question] = asked.at(-1)!.data.waiting;
      expect(question).toEqual({
        event: 'question',
        data: {
          id: expect.any(String),
          text: 'Keep local time or switch to UTC?',
          options: ['Keep local time', 'Switch to UTC'],
        },
      });
      const path = `/api/v1/chats/${body.id}/answers`;
      const answer = { question: question.data.id, answer: 'Switch to UTC' };
      expect(
        (
          await call('POST', path, {
            body: { question: question.data.id, allow: true },
          })
        ).body.error.code,
      ).toBe('WRONG_ANSWER_KIND');

      expect((await call('POST', path, { body: answer })).status).toBe(202);
      expect((await call('POST', path, { body: answer })).status).toBe(202);
      const heard = await follow(body.id, ended);
      expect(heard.map(({ event }) => event)).toContain('answered');
      expect(
        heard.filter(({ event }) => event === 'message').at(-1)!.data.text,
      ).toContain('Switch to UTC');

      await reboot();
      expect(await call('POST', path, { body: answer })).toEqual({
        status: 202,
        body: { status: 'completed' },
      });
      expect(
        await call('POST', path, {
          body: { ...answer, answer: 'Keep local time' },
        }),
      ).toEqual({
        status: 409,
        body: {
          error: { code: 'ALREADY_ANSWERED', message: expect.any(String) },
        },
      });
      expect(
        (await call('POST', path, { body: { ...answer, question: 'other' } }))
          .status,
      ).toBe(404);
    }),
    Infinity,
  );

  it('allows a command of the CLI once, after showing what it is', async () => {
    const { body } = await start({ agent: 'linus', message: 'RUN npm test' });
    const asked = await follow(body.id, waits);
    const [approval] = asked.at(-1)!.data.waiting;
    expect(approval).toEqual({
      event: 'approval',
      data: { id: expect.any(String), tool: 'Bash', text: 'npm test' },
    });

    const path = `/api/v1/chats/${body.id}/answers`;
    expect(
      (
        await call('POST', path, {
          body: { question: approval.data.id, allow: true },
        })
      ).status,
    ).toBe(202);
    expect(
      (await follow(body.id, ended))
        .filter(({ event }) => event === 'message')
        .at(-1)!.data.text,
    ).toBe('Ran it');
    expect(
      (
        await call('POST', path, {
          body: { question: approval.data.id, allow: false },
        })
      ).status,
    ).toBe(409);
  });

  it('goes on with a chat once a message, and stops one, as often as asked', async () => {
    const gate = join(root, 'gate');
    const { body } = await start({
      agent: 'claude',
      project: 'Shelf',
      message: 'Hello',
    });
    await follow(body.id, ended);
    const number = randomUUID();
    const send = (message: string): Promise<Reply> =>
      call('POST', `/api/v1/chats/${body.id}/messages`, {
        body: { message },
        number,
      });
    expect((await send(`WORK ${gate}`)).status).toBe(202);
    expect((await send(`WORK ${gate}`)).status).toBe(202);
    expect((await send('Other')).body.error.code).toBe(
      'IDEMPOTENCY_KEY_REUSED',
    );
    expect(prompts().filter((prompt) => prompt.includes(gate))).toHaveLength(1);

    const stop = (): Promise<Reply> =>
      call('POST', `/api/v1/chats/${body.id}/stop`, { body: {} });
    expect(
      await call('POST', `/api/v1/chats/${body.id}/stop`, {
        body: { after: 60 },
      }),
    ).toMatchObject({
      status: 400,
      body: { error: { code: expect.any(String) } },
    });
    expect(await stop()).toEqual({ status: 200, body: { stopped: true } });
    expect((await follow(body.id, ended)).at(-1)!.data.status).toBe('stopped');
    expect(await stop()).toEqual({ status: 200, body: { stopped: false } });
  });

  it('says a turn failed, and why', async () => {
    const { body } = await start({
      agent: 'claude',
      project: 'Shelf',
      message: 'FAIL',
    });
    const frames = await follow(body.id, ended);
    expect(frames.at(-1)!.data.status).toBe('failed');
    expect(
      frames.find(({ event }) => event === 'error')!.data.message,
    ).toContain('It broke');
  });

  it('lists the chats of a project a page at a time', async () => {
    const all = await call('GET', '/api/v1/chats?project=shelf', {
      key: READER,
    });
    const ids: string[] = [];
    let before = '';
    do {
      const page = await call(
        'GET',
        `/api/v1/chats?project=shelf&limit=2${before}`,
      );
      ids.push(...idsOf(page));
      before =
        page.body.next === null
          ? ''
          : `&before=${encodeURIComponent(page.body.next)}`;
    } while (before !== '');
    expect(ids).toEqual(idsOf(all));
    expect(new Set(ids).size).toBe(ids.length);
    expect((await call('GET', '/api/v1/chats?project=pantry')).body).toEqual({
      chats: [],
      next: null,
    });
  });

  it.each([
    [
      'a mode',
      { agent: 'claude', project: 'Shelf', message: 'x', approval: 'auto' },
      400,
      'INVALID_REQUEST',
    ],
    [
      'a folder',
      { agent: 'claude', project: 'Shelf', message: 'x', cwd: '/' },
      400,
      'INVALID_REQUEST',
    ],
    [
      'no message',
      { agent: 'claude', project: 'Shelf', message: ' ' },
      400,
      'INVALID_REQUEST',
    ],
    [
      'too long a message',
      { agent: 'claude', project: 'Shelf', message: 'x'.repeat(100_001) },
      400,
      'INVALID_REQUEST',
    ],
    [
      'no project of several',
      { agent: 'claude', message: 'x' },
      400,
      'PROJECT_REQUIRED',
    ],
    [
      'an unknown project',
      { agent: 'claude', project: 'attic', message: 'x' },
      404,
      'PROJECT_NOT_FOUND',
    ],
    [
      'an unknown agent',
      { agent: 'nobody', project: 'Shelf', message: 'x' },
      404,
      'AGENT_NOT_FOUND',
    ],
    [
      'an agent of another project',
      { agent: 'linus', project: 'Pantry', message: 'x' },
      404,
      'AGENT_NOT_FOUND',
    ],
  ])('refuses %s', async (_what, body, status, code) => {
    expect(await start(body)).toEqual({
      status,
      body: { error: { code, message: expect.any(String) } },
    });
  });

  it('refuses two projects of one name with both ids', async () => {
    mkdirSync(join(root, 'twin'));
    const twin = await call('POST', '/v1/projects', {
      body: { name: 'pantry', folder: join(root, 'twin') },
      key: null,
    });
    const refused = await start({
      agent: 'claude',
      project: 'Pantry',
      message: 'x',
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('AMBIGUOUS');
    expect(refused.body.error.message).toContain(twin.body.id);
  });

  it('holds each request to its key, and answers in one shape for what is not there', async () => {
    expect((await call('GET', '/api/v1/chats', { key: null })).body).toEqual({
      error: { code: 'UNAUTHORIZED', message: expect.any(String) },
    });
    const body = { agent: 'claude', project: 'Shelf', message: 'x' };
    expect(
      await call('POST', '/api/v1/chats', { body, key: READER, number: 'n' }),
    ).toEqual({
      status: 403,
      body: { error: { code: 'READ_ONLY_KEY', message: expect.any(String) } },
    });
    expect(
      (await call('POST', '/api/v1/chats', { body })).body.error.code,
    ).toBe('IDEMPOTENCY_KEY_REQUIRED');
    for (const path of [
      '/api/v1/settings',
      `/api/v1/chats/${randomUUID()}`,
      '/api/v1/chats/x/events',
    ]) {
      const missing = await call('GET', path);
      expect(missing.status, path).toBe(404);
      expect(missing.body, path).toEqual({
        error: { code: expect.any(String), message: expect.any(String) },
      });
    }
  });
});
