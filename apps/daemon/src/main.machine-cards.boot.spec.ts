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
import { removePluginFolder } from './v1/plugins/utils/plugin-folder';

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
  await removePluginFolder(join(root, 'mac', 'plugins'));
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
  const runId = await chat(`TOOL ${tool} ${JSON.stringify(args)}`);
  const card = await vi.waitFor(async () => {
    const items = await itemsOf(runId);
    const found = items.find(({ kind }) => kind === 'approval_request');
    expect(found, JSON.stringify(items.at(1)?.payload)).toBeDefined();
    return found!.payload;
  });
  expect(card.toolName).toBe(tool);
  return { runId, card };
}

async function chat(text: string): Promise<string> {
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
    text,
    clientMessageId: randomUUID(),
  });
  expect(sent.status, JSON.stringify(sent.body)).toBe(201);
  return runId;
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

const windowOf = ({ info }: BootedDaemon): Socket =>
  io(`http://${info.host}:${info.port}`, {
    path: '/ws',
    transports: ['websocket'],
    auth: { token: info.token },
  });

/** Approves the card in a window and answers what the daemon said to it. */
const verdictIn = (
  window: Socket,
  { runId, card }: { runId: string; card: { id: string } },
): Promise<string> =>
  new Promise((resolve) => {
    window.on('verdict_ack', (ack: { status: string }) => resolve(ack.status));
    window.on('connect', () =>
      window.emit('verdict', { runId, requestId: card.id, allow: true }),
    );
  });

const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const SETTINGS = {
  runConfigs: [],
  fastActions: [],
  configProfiles: [],
  customInstructions: '',
  replyLanguage: 'French',
  theme: 'system',
  commandCenterInstructions: '',
  memory: { enabled: true, agentWrites: 'active', nativeMemoryOff: false },
  knowledge: { enabled: true, agentWrites: 'review' },
  lessons: { mode: 'off', reflector: null, checker: null },
  keptSessionIdleMinutes: 60,
  keptSessionLimit: null,
  agentsAtOnce: null,
  semanticSearch: {
    enabled: false,
    sources: { memory: true, knowledge: true, chats: true },
    chatWindowDays: null,
  },
  commitAttribution: {
    mode: 'off',
    nameTemplate: '{member}',
    addressTemplate: '{member}@example.com',
    agentTrailer: true,
  },
};

const groupsOf = async (of: BootedDaemon): Promise<string[]> => {
  const groups = (await ask(of, 'GET', '/v1/groups')).body as {
    name: string;
  }[];
  return groups.map(({ name }) => name);
};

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

  it('changes a setting of this Mac, and hears of it from the window that wrote it', async () => {
    const pushed = await ask(mac, 'PUT', '/v1/app-settings/snapshot', {
      revision: 'r1',
      settings: SETTINGS,
    });
    expect(pushed.status, JSON.stringify(pushed.body)).toBe(200);
    const asked = await raised('save_settings', { replyLanguage: 'Greek' });
    expect(asked.card.input.changes).toMatchObject([
      { was: 'French', becomes: 'Greek' },
    ]);
    const window = windowOf(mac);
    try {
      const status = await verdictIn(window, asked);
      expect(status).toBe('applied');
      window.emit('card_report', {
        runId: asked.runId,
        requestId: asked.card.id,
        outcome: 'saved',
        revision: 'r2',
      });
      expect(await told(asked.runId)).toContain('saved');
    } finally {
      window.disconnect();
    }
  });

  it('changes the instructions of a project of this Mac', async () => {
    const asked = await raised('save_project_instructions', {
      projectId: project,
      blocks: [{ id: 'parcels', title: 'Parcels', text: 'Weigh them twice.' }],
      baseRevision: 0,
    });
    expect((await press(mac, asked)).status).toBe(204);
    expect(await told(asked.runId)).toContain('saved');
    const { body } = await ask(mac, 'GET', `/v1/projects/${project}`);
    expect(JSON.stringify(body.instructionBlocks)).toContain(
      'Weigh them twice.',
    );
  });

  it('puts a schedule on this Mac, in the project of the chat', async () => {
    const asked = await raised('propose_schedule', {
      action: 'create',
      name: 'Weigh parcels',
      prompt: 'Weigh every parcel',
      repeat: { kind: 'daily', time: '09:00' },
      agent: 'claude',
    });
    expect(asked.card.input).toMatchObject({ projectName: 'Shelf' });
    expect((await press(mac, asked)).status).toBe(204);
    await vi.waitFor(async () =>
      expect(await told(asked.runId)).toContain('it was created'),
    );
    const schedules = async (of: BootedDaemon) =>
      JSON.stringify((await ask(of, 'GET', '/v1/schedules')).body);
    expect(await schedules(mac)).toContain('Weigh parcels');
    expect(await schedules(server)).not.toContain('Weigh parcels');
  });

  it('keeps a plugin on this Mac with the files of the folder the agent made it in, and hands them out to change', async () => {
    const dir = join(root, 'there', 'weights');
    mkdirSync(dir);
    writeFileSync(
      join(dir, 'plugin.yaml'),
      [
        'name: Weights',
        'command: ./weigh.sh',
        'folders: []',
        'view:',
        '  - id: root',
        '    component: Text',
        '    text: Weights',
      ].join('\n'),
    );
    writeFileSync(join(dir, 'weigh.sh'), '#!/bin/sh\necho 7');
    const asked = await raised('save_plugin', { dir });
    expect((await press(mac, asked)).status).toBe(204);
    expect(await told(asked.runId)).toMatch(/Tool said: .*[Ss]aved/);
    const plugins = async (of: BootedDaemon) =>
      JSON.stringify((await ask(of, 'GET', '/v1/plugins')).body);
    expect(await plugins(mac)).toContain('Weights');
    expect(await plugins(server)).not.toContain('Weights');

    const reader = await chat('TOOL read_plugin {"slug":"weights"}');
    const [, copy] = /(\/[^"\\ ]*geniro-plugin-weights-[A-Za-z0-9]+)/.exec(
      await told(reader),
    )!;
    expect(copy!.startsWith(join(root, 'scratch'))).toBe(true);
    expect(readFileSync(join(copy!, 'weigh.sh'), 'utf8')).toContain('echo 7');
  });

  it('puts a team with a picture in the library of this Mac', async () => {
    const picture = join(root, 'there', 'grace.png');
    writeFileSync(picture, Buffer.from(PIXEL, 'base64'));
    const asked = await raised('propose_team', {
      team: {
        name: 'Weighers',
        members: [
          {
            id: 'grace',
            name: 'Grace',
            agent: 'claude',
            approval: 'ask',
            role: 'Weighs',
          },
        ],
        triggers: [{ id: 'first', kind: 'first-message', member: 'grace' }],
        instructionBlocks: [],
      },
      pictures: { grace: picture },
      summary: 'A team that weighs',
    });
    const [held] = asked.card.input.pictures as { id: string }[];
    const cropped = await ask(mac, 'POST', '/v1/teams/avatars', {
      data: PIXEL,
      cropOf: held!.id,
    });
    expect(cropped.status, JSON.stringify(cropped.body)).toBe(201);
    expect((await press(mac, asked)).status).toBe(204);
    await vi.waitFor(async () =>
      expect(
        JSON.stringify((await ask(mac, 'GET', '/v1/teams')).body),
      ).toContain('Weighers'),
    );
    expect(
      JSON.stringify((await ask(server, 'GET', '/v1/teams')).body),
    ).not.toContain('Weighers');
  });

  it('adds a connection to this Mac', async () => {
    const asked = await raised('save_mcp_server', {
      name: 'docs',
      url: 'https://docs.example.com/mcp',
      scope: 'global',
    });
    expect((await press(mac, asked)).status).toBe(204);
    expect(await told(asked.runId)).toContain('saved');
    expect(
      JSON.stringify((await ask(mac, 'GET', '/v1/mcp-registry/servers')).body),
    ).toContain('docs.example.com');
  });

  it.each([
    ['read_settings', {}, 'French|Greek'],
    ['list_schedules', { projectId: 'Shelf' }, 'project Shelf'],
    ['read_teams', {}, 'Tool said: .*slug'],
  ])('reads with %s what this Mac holds', async (tool, args, words) => {
    const runId = await chat(`TOOL ${tool} ${JSON.stringify(args)}`);
    expect(await told(runId)).toMatch(new RegExp(words));
  });

  it('plans an initiative on the board of this Mac, and asks for the approval on both', async () => {
    const epic = await ask(mac, 'POST', '/v1/tasks', {
      projectId: project,
      type: 'epic',
      title: 'Weigh everything',
    });
    expect(epic.status, JSON.stringify(epic.body)).toBe(201);
    const runId = await chat(
      `TOOL plan_epic ${JSON.stringify({
        epic: epic.body.id,
        base_revision: 0,
        done_when: ['Every parcel is weighed'],
        tasks: [{ id: 'scale', title: 'Buy a scale', type: 'task' }],
      })}`,
    );
    const said = await told(runId);
    const planned = await ask(mac, 'GET', `/v1/epics/${epic.body.id}`);
    expect(JSON.stringify(planned.body.proposal), said).toContain(
      'Buy a scale',
    );
    for (const of of [mac, server]) {
      await vi.waitFor(async () => {
        const { body } = await ask(of, 'GET', `/v1/chats?runId=${runId}`);
        expect(body[0].flag).toMatchObject({ action: 'approve' });
      });
    }
  });

  it('asks this Mac to share a page an agent there published, which goes by its own switch', async () => {
    const { status, body } = await ask(mac, 'PUT', '/v1/shares/config', {
      destinations: [],
      defaultDestinationId: null,
      agentsMayShare: false,
      autoRevokeAfterDays: null,
    });
    expect(status, JSON.stringify(body)).toBe(200);
    const runId = await chat(
      `TOOL show_artifact ${JSON.stringify({
        title: 'Weights',
        html: '<p>Seven kilos</p>',
        share: true,
      })}`,
    );
    expect(await told(runId)).toContain(
      'the user has not allowed agents to share pages',
    );
  });
});
