import { randomUUID } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { io, type Socket } from 'socket.io-client';
import { describe, expect, it, vi } from 'vitest';

import {
  afterAllDaemon,
  beforeAllDaemon,
  bootDaemon,
  type BootedDaemon,
  stopDaemon,
} from './__tests__/boot-daemon';
import { writeScriptedClaude } from './v1/external-api/__tests__/scripted-claude';
import {
  CodeDoor,
  Gateway,
  LOCATION,
} from './v1/machine-chats/__tests__/two-geniros';

/** The cards an agent on the user's server raises about what the Mac of its chat keeps: two real daemons and a way between them. */

let root: string;
let mac: BootedDaemon;
let server: BootedDaemon;
let gateway: Gateway;
let door: CodeDoor;
let project: string;

async function ask(
  { info }: BootedDaemon,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any }> {
  const response = await fetch(`http://${info.host}:${info.port}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${info.token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text === '' ? null : JSON.parse(text),
  };
}

const boot = (name: 'mac' | 'server'): Promise<BootedDaemon> =>
  bootDaemon(join(root, name), {
    ...(name === 'server'
      ? { GENIRO_WINDOWLESS: 'true', TMPDIR: join(root, 'scratch') }
      : {}),
    GENIRO_CLI_PATHS: JSON.stringify({
      claude: join(root, 'claude'),
      codex: '/usr/bin/false',
      'cursor-agent': '/usr/bin/false',
      grok: '/usr/bin/false',
    }),
  });

beforeAllDaemon(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-cards-')));
  for (const folder of ['mac', 'server', 'shelf', 'there', 'scratch']) {
    mkdirSync(join(root, folder));
  }
  writeFileSync(join(root, 'prompts.log'), '');
  writeScriptedClaude(join(root, 'claude'), join(root, 'prompts.log'));
  [mac, server] = await Promise.all([boot('mac'), boot('server')]);
  gateway = new Gateway(() => server.info);
  await gateway.listen();
  door = new CodeDoor(join(root, 'there'), () => mac.info.mainToken);
  const linked = await ask(
    mac,
    'PUT',
    '/v1/machines/links',
    { machines: [gateway.link()], codeDoor: await door.listen() },
    { 'x-geniro-main': mac.info.mainToken },
  );
  expect(linked.status).toBe(200);
  await vi.waitFor(async () => {
    const { body } = await ask(mac, 'GET', '/v1/machines');
    expect(body.machines[0].agents).toContain('claude');
  });
  const made = await ask(mac, 'POST', '/v1/projects', {
    name: 'Shelf',
    folder: join(root, 'shelf'),
  });
  project = String(made.body.id);
});

afterAllDaemon(async () => {
  await gateway.close();
  door.close();
  await Promise.all([stopDaemon(mac.child), stopDaemon(server.child)]);
  rmSync(root, { recursive: true, force: true });
});

interface Card {
  kind: string;
  payload: { id: string; toolName?: string; input?: any };
}

const itemsOf = async (runId: string): Promise<Card[]> =>
  (await ask(mac, 'GET', `/v1/chats/${runId}/items`)).body.items as Card[];

/** A chat on the server whose agent calls a tool of Geniro's, up to the card it raises. */
async function raised(
  tool: string,
  args: object,
): Promise<{ runId: string; card: Card['payload'] }> {
  const runId = randomUUID();
  const started = await ask(mac, 'POST', '/v1/chats', {
    runId,
    agentKind: 'claude',
    cwd: join(root, 'shelf'),
    approvalMode: 'ask',
    location: LOCATION,
  });
  expect(started.status, JSON.stringify(started.body)).toBe(201);
  const sent = await ask(mac, 'POST', `/v1/chats/${runId}/messages`, {
    text: `TOOL ${tool} ${JSON.stringify(args)}`,
    clientMessageId: randomUUID(),
  });
  expect(sent.status, JSON.stringify(sent.body)).toBe(201);
  const card = await vi.waitFor(async () => {
    const items = await itemsOf(runId);
    const found = items.find(({ kind }) => kind === 'approval_request');
    expect(found, JSON.stringify(items.at(-1))).toBeDefined();
    return found!.payload;
  });
  expect(card.toolName).toBe(tool);
  return { runId, card };
}

const press = (
  on: BootedDaemon,
  { runId, card }: { runId: string; card: { id: string } },
  verdict: object = { allow: true },
  headers = {},
) =>
  ask(
    on,
    'POST',
    `/v1/chats/${runId}/questions/${encodeURIComponent(card.id)}/verdict`,
    verdict,
    headers,
  );

/** What the agent was told once its card was answered. */
const told = (runId: string): Promise<string> =>
  vi.waitFor(async () => {
    const items = JSON.stringify(await itemsOf(runId));
    expect(items).toMatch(/Tool said: |approval_verdict.*You said: /);
    return items;
  });

const groupsOf = async (of: BootedDaemon): Promise<string[]> =>
  (await ask(of, 'GET', '/v1/groups')).body.map(
    ({ name }: { name: string }) => name,
  );

describe('a card of an agent on the server about what this Mac keeps', () => {
  it('changes this Mac once the user approved it here, and nothing on the server', async () => {
    const asked = await raised('save_group', { name: 'Parcels' });
    expect(await groupsOf(mac)).not.toContain('Parcels');
    expect((await press(mac, asked)).status).toBe(204);
    expect(await told(asked.runId)).toContain('saved');
    expect(await groupsOf(mac)).toContain('Parcels');
    expect(await groupsOf(server)).not.toContain('Parcels');
  });

  it('changes nothing when it is declined', async () => {
    const asked = await raised('save_group', { name: 'Refused' });
    await press(mac, asked, { allow: false });
    await told(asked.runId);
    expect(await groupsOf(mac)).not.toContain('Refused');
  });

  it('takes no word of the server for a yes', async () => {
    const asked = await raised('save_group', { name: 'Forged' });
    await press(server, asked);
    expect(await told(asked.runId)).toContain('not approved there');
    expect(await groupsOf(mac)).not.toContain('Forged');
    expect(await groupsOf(server)).not.toContain('Forged');
  });

  it('is not taken in the server’s own window', async () => {
    const asked = await raised('save_group', { name: 'Elsewhere' });
    const window: Socket = io(
      `http://${server.info.host}:${server.info.port}`,
      {
        path: '/ws',
        transports: ['websocket'],
        auth: { token: server.info.token },
      },
    );
    try {
      const status = await new Promise((resolve) => {
        window.on('verdict_ack', (ack: { status: string }) =>
          resolve(ack.status),
        );
        window.on('connect', () =>
          window.emit('verdict', {
            runId: asked.runId,
            requestId: asked.card.id,
            allow: true,
          }),
        );
      });
      expect(status).toBe('invalid');
    } finally {
      window.disconnect();
    }
    expect((await press(mac, asked)).status).toBe(204);
    expect(await told(asked.runId)).toContain('saved');
    expect(await groupsOf(mac)).toContain('Elsewhere');
  });
});
