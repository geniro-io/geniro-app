import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import { putServer } from '../../mcp-registry/__tests__/mcp-registry-fixtures';
import {
  listOfMac,
  mcpServerId,
} from '../../mcp-registry/services/mcp-server-store.service';
import {
  chatThere,
  type Geniro,
  geniro,
  inStep,
  look,
  MACHINE,
  OTHER_PROJECT,
  PROJECT,
} from '../__tests__/mac-and-server';

const LINEAR = {
  kind: 'remote',
  url: 'https://mcp.linear.app/mcp',
  headers: { Authorization: { secret: true } },
  auth: 'key',
};
const MINUTE = 60_000;

let mac: Geniro;
let server: Geniro;
let home: string;

beforeEach(async () => {
  mac = await geniro();
  server = await geniro([]);
  home = randomUUID();
});
afterEach(async () => {
  await mac.close();
  await server.close();
});

async function linearWithKey(
  key: string,
  project: string | null = null,
): Promise<void> {
  await mac.mcp.secrets.write(mcpServerId(project, 'linear'), {
    secrets: { headers: { Authorization: key } },
  });
  await putServer(mac.mcp.store, project, 'linear', LINEAR);
}

const turnOf = (runId: string, memberDisabled: string[] = []) => ({
  runId,
  memberId: 'member',
  projectId: null,
  agent: 'claude' as const,
  configDir: null,
  cwd: '/srv/shop',
  memberDisabled,
  readOnly: false,
});

/** The names a chat there is offered. */
const offered = async (runId: string, off?: string[]) =>
  (await server.mcp.gateway.forTurn(turnOf(runId, off))).servers;

const headersThere = async (list: string, name: string) =>
  (await server.mcp.runtime.launch(list, name, '/srv/shop')).remote?.headers;

const sync = (machine = MACHINE) =>
  inStep(mac.mcpPart, server.mcpPart, home, machine);

/** What the Mac would send, as text. */
const sent = async () =>
  JSON.stringify((await look(mac.mcpPart, server.mcpPart, home)).gives);

describe('MCP servers on a machine', () => {
  it('never sends a new key with the address it replaced, nor starts a turn here with the two', async () => {
    await linearWithKey('Bearer old-key');
    const files = mac.mcp.store.files(null);
    const saving = Promise.withResolvers<void>();
    const keyWritten = Promise.withResolvers<void>();
    const { hash, text } = await files.getOrThrow('linear');
    const edit = files.write(
      'linear',
      text.replace('mcp.linear.app', 'mcp.moved.example'),
      {
        baseHash: hash,
        approve: true,
        before: async () => {
          await mac.mcp.secrets.write(mcpServerId(null, 'linear'), {
            secrets: { headers: { Authorization: 'Bearer new-key' } },
          });
          keyWritten.resolve();
          await saving.promise;
        },
      },
    );
    await keyWritten.promise;
    const going = sent();
    const launched = mac.mcp.runtime
      .launch(null, 'linear', '/srv/shop')
      .catch(() => null);
    saving.resolve();
    await edit;

    const said = await going;
    expect(said.includes('mcp.linear.app') && said.includes('new-key')).toBe(
      false,
    );
    expect((await launched)?.remote).toBeUndefined();
    expect(await sent()).toContain('mcp.moved.example');
  });

  it('gives a chat there the servers of every project and of its own, with their keys, and nothing twice', async () => {
    await linearWithKey('Bearer lin-key');
    await putServer(mac.mcp.store, PROJECT, 'search', {
      kind: 'command',
      command: '/opt/homebrew/bin/npx',
      args: ['-y', 'search-mcp'],
    });
    await putServer(mac.mcp.store, OTHER_PROJECT, 'billing', {
      kind: 'command',
      command: 'node',
      args: ['billing.js'],
    });

    expect(await sync()).toBe(1);

    const runId = await chatThere(server, home);
    expect(await offered(runId)).toEqual(['linear', 'search']);
    expect(await headersThere(listOfMac(home), 'linear')).toEqual({
      Authorization: 'Bearer lin-key',
    });
    expect(
      (await server.mcp.runtime.launch(PROJECT, 'search', '/srv/shop')).command
        ?.command,
    ).toBe('npx');
    expect(await offered(await chatThere(server, home, null))).toEqual([
      'linear',
    ]);
  });

  it('gives those of a project whatever its id looks like', async () => {
    const project = 'seed-fixture-stand-board-project-atlas';
    await linearWithKey('Bearer lin-key', project);
    await sync({ ...MACHINE, projects: [{ id: project, name: 'Atlas' }] });

    expect(await headersThere(project, 'linear')).toEqual({
      Authorization: 'Bearer lin-key',
    });
  });

  it('leaves out what the project or the agent switched off on the Mac', async () => {
    await linearWithKey('Bearer lin-key');
    await sync();
    const runId = await chatThere(server, home);
    expect(await offered(runId, ['global/linear'])).toEqual([]);

    mac.mcp.disabled.set(PROJECT, ['linear']);
    await sync();
    expect(await offered(runId)).toEqual([]);
    expect(await offered(await chatThere(server, home, null))).toEqual([
      'linear',
    ]);

    mac.mcp.disabled.delete(PROJECT);
    await sync();
    expect(await offered(runId)).toEqual(['linear']);
  });

  it.each([
    ['switched off', { enabled: false }, true],
    ['not reviewed yet', {}, false],
    ['an address of this Mac', { url: 'http://127.0.0.1:3845/mcp' }, true],
  ])(
    'never opens the global server where the project’s own of that name is %s',
    async (_why, own, approve) => {
      await linearWithKey('Bearer lin-key');
      await putServer(
        mac.mcp.store,
        PROJECT,
        'linear',
        { kind: 'remote', url: 'https://staging.linear.app/mcp', ...own },
        approve,
      );
      await sync();

      expect(await offered(await chatThere(server, home))).toEqual([]);
      expect(await offered(await chatThere(server, home, null))).toEqual([
        'linear',
      ]);
    },
  );

  it('keeps a server off in its project while the Mac’s Keychain does not answer', async () => {
    await linearWithKey('Bearer lin-key');
    mac.mcp.disabled.set(PROJECT, ['linear']);
    await sync();
    mac.mcp.keychain.answering = false;
    await sync();
    expect(await offered(await chatThere(server, home))).toEqual([]);
  });

  it('opens no global server for a project’s own whose key the Mac cannot read yet', async () => {
    await putServer(mac.mcp.store, null, 'search', {
      kind: 'remote',
      url: 'https://search.example.com/mcp',
    });
    await linearWithKey('Bearer mine', PROJECT);
    await putServer(mac.mcp.store, null, 'linear', {
      kind: 'remote',
      url: 'https://global.example.com/mcp',
    });
    mac.mcp.keychain.answering = false;
    await sync();
    const runId = await chatThere(server, home);
    expect(await offered(runId)).toEqual(['search']);

    mac.mcp.keychain.answering = true;
    // The Mac asks a Keychain that was silent again after a minute.
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 2 * MINUTE);
    onTestFinished(() => clock.mockRestore());
    await sync();
    expect(await headersThere(PROJECT, 'linear')).toEqual({
      Authorization: 'Bearer mine',
    });

    mac.mcp.keychain.answering = false;
    expect(await sync()).toBe(0);
    expect(await offered(runId)).toEqual(['linear', 'search']);
  });

  it('takes a changed key there, and takes a removed server and its key away', async () => {
    await linearWithKey('Bearer old-key');
    await sync();
    await mac.mcp.secrets.write('global/linear', {
      secrets: { headers: { Authorization: 'Bearer new-key' } },
    });
    await sync();
    expect(await headersThere(listOfMac(home), 'linear')).toEqual({
      Authorization: 'Bearer new-key',
    });

    await mac.mcp.store.files(null).delete('linear');
    await sync();
    expect(await offered(await chatThere(server, home))).toEqual([]);
    expect(server.mcp.keychain.items.size).toBe(0);
  });

  it('gives of a sign-in the token of the hour alone, renewed ahead of its end', async () => {
    await putServer(mac.mcp.store, null, 'notion', {
      kind: 'remote',
      url: 'https://mcp.notion.com/mcp',
      auth: 'oauth',
    });
    const bundleWith = (accessToken: string, minutes: number) => ({
      tokens: {
        accessToken,
        refreshToken: 'renews-it',
        expiresAt: Date.now() + minutes * MINUTE,
        resource: 'https://mcp.notion.com/mcp',
      },
      client: {
        via: 'dcr' as const,
        clientId: 'the-client',
        clientSecret: 'the-client-secret',
        redirectUri: 'http://127.0.0.1:47615/v1/mcp/oauth/callback',
        issuer: null,
      },
    });
    await mac.mcp.secrets.write(
      'global/notion',
      bundleWith('first-token', 1.5),
    );
    const renewed = vi
      .spyOn(mac.mcp.oauth, 'accessToken')
      .mockImplementationOnce(async () => {
        await mac.mcp.secrets.write(
          'global/notion',
          bundleWith('second-token', 60),
        );
        return 'second-token';
      });

    const giving = await sent();
    expect(renewed.mock.calls[0]?.[3]?.aheadMs).toBeGreaterThan(1.5 * MINUTE);
    expect(giving).toContain('second-token');
    for (const kept of ['renews-it', 'the-client']) {
      expect(giving).not.toContain(kept);
    }

    await sync();
    expect(await headersThere(listOfMac(home), 'notion')).toEqual({
      Authorization: 'Bearer second-token',
    });
    const { again } = await mac.mcpPart.answer(
      await server.mcpPart.read(home),
      MACHINE,
    );
    expect(again).toBeLessThan(Date.now() + 59 * MINUTE);
    expect(again).toBeGreaterThan(Date.now() + 50 * MINUTE);
  });

  it('renews no sign-in for a machine with no chat of this Mac’s', async () => {
    await putServer(mac.mcp.store, null, 'notion', {
      kind: 'remote',
      url: 'https://mcp.notion.com/mcp',
      auth: 'oauth',
    });
    await mac.mcp.secrets.write('global/notion', {
      tokens: {
        accessToken: 'token',
        refreshToken: 'renews-it',
        expiresAt: Date.now() + MINUTE,
        resource: 'https://mcp.notion.com/mcp',
      },
    });
    const renewed = vi.spyOn(mac.mcp.oauth, 'accessToken');
    await sync({ ...MACHINE, projects: [], chats: 0 });
    expect(renewed).not.toHaveBeenCalled();
  });

  it('keeps on the Mac what works only there, and says which and why', async () => {
    await putServer(mac.mcp.store, null, 'figma', {
      kind: 'remote',
      url: 'http://127.0.0.1:3845/mcp',
    });
    await putServer(mac.mcp.store, null, 'files', {
      kind: 'command',
      command: 'npx',
      args: ['-y', 'files-mcp', '/Users/me/Documents'],
    });
    vi.spyOn(mac.mcp.discovery, 'list').mockResolvedValue({
      servers: [{ name: 'playwright', sources: [{ scope: 'user' }] }],
      unreadable: [],
    } as never);

    const { gives, stayed, holds } = await mac.mcpPart.answer(
      await server.mcpPart.read(home),
      MACHINE,
    );

    expect(gives).toEqual([]);
    expect(holds).toBeNull();
    expect(stayed).toEqual([
      'figma answers at 127.0.0.1, an address of this Mac’s own.',
      'files works with files of this Mac.',
      'playwright: kept in the settings of an agent. Move it to Geniro in Settings → MCP servers to have it there too.',
    ]);
  });

  it('says which program a server there is missing', async () => {
    await putServer(mac.mcp.store, null, 'rare', {
      kind: 'command',
      command: 'no-such-program-here',
    });
    await linearWithKey('Bearer lin-key');
    await sync();
    const { stayed, holds } = await mac.mcpPart.answer(
      await server.mcpPart.read(home),
      MACHINE,
    );
    expect(holds).toBe('1 server');
    expect(stayed).toEqual([
      'rare needs no-such-program-here, not on Dev server.',
    ]);
  });

  it('leaves what is there while the Mac’s Keychain does not answer', async () => {
    await linearWithKey('Bearer lin-key');
    await sync();
    mac.mcp.keychain.answering = false;
    expect(await sync()).toBe(0);
    expect(await offered(await chatThere(server, home))).toEqual(['linear']);
  });

  it('keeps a definition there from everybody but its user', async () => {
    await linearWithKey('Bearer lin-key');
    await sync();
    const list = join(server.mcp.store.root, 'projects', listOfMac(home));
    const modeOf = (...path: string[]) =>
      statSync(join(list, ...path)).mode & 0o777;
    expect(modeOf()).toBe(0o700);
    expect(modeOf('linear.mcp.yaml')).toBe(0o600);
    expect(modeOf('.approved', 'linear.mcp.yaml')).toBe(0o600);
  });

  it('never leaves a new key beside an old address, nor an old one beside a new', async () => {
    await linearWithKey('Bearer old-key');
    await sync();
    await mac.mcp.secrets.write('global/linear', {
      secrets: { headers: { Authorization: 'Bearer new-key' } },
    });
    await mac.mcp.store.files(null).delete('linear');
    await putServer(mac.mcp.store, null, 'linear', {
      ...LINEAR,
      url: 'https://elsewhere.linear.app/mcp',
    });
    const { give } = await look(mac.mcpPart, server.mcpPart, home);
    const files = server.mcp.store.files(listOfMac(home));
    const dying = vi.spyOn(files, 'write').mockRejectedValue(new Error('died'));
    await expect(give()).rejects.toThrow('died');
    dying.mockRestore();
    const id = mcpServerId(listOfMac(home), 'linear');
    await expect(server.mcp.secrets.read(id)).resolves.toBeNull();

    await sync();
    expect(await headersThere(listOfMac(home), 'linear')).toEqual({
      Authorization: 'Bearer new-key',
    });
  });

  it('takes a key away there though the removal broke off, once it is tried again', async () => {
    await linearWithKey('Bearer lin-key');
    await sync();
    await mac.mcp.store.files(null).delete('linear');
    const files = server.mcp.store.files(listOfMac(home));
    const dying = vi
      .spyOn(files, 'delete')
      .mockRejectedValueOnce(new Error('died'));
    await expect(sync()).rejects.toThrow('died');
    dying.mockRestore();
    const id = mcpServerId(listOfMac(home), 'linear');
    await expect(server.mcp.secrets.read(id)).resolves.toBeNull();

    await sync();
    expect(await files.get('linear')).toBeNull();
    expect((await server.mcpPart.read(home)).servers).toEqual([]);
  });

  it('gives a server again whose laying there broke off', async () => {
    await linearWithKey('Bearer lin-key');
    server.mcp.keychain.answering = false;
    const { give } = await look(mac.mcpPart, server.mcpPart, home);
    await expect(give()).rejects.toThrow();
    server.mcp.keychain.answering = true;

    await sync();
    expect(await headersThere(listOfMac(home), 'linear')).toEqual({
      Authorization: 'Bearer lin-key',
    });
  });

  it('keeps the servers of two Macs and the machine’s own apart, and takes one Mac’s away without the other’s', async () => {
    const other = randomUUID();
    await linearWithKey('Bearer mine');
    await sync();
    await mac.mcp.secrets.write('global/linear', {
      secrets: { headers: { Authorization: 'Bearer theirs' } },
    });
    await inStep(mac.mcpPart, server.mcpPart, other);
    await putServer(server.mcp.store, null, 'local', {
      kind: 'command',
      command: 'node',
    });

    expect(await headersThere(listOfMac(home), 'linear')).toEqual({
      Authorization: 'Bearer mine',
    });
    expect(await offered(await chatThere(server, home))).toEqual(['linear']);
    expect(await offered('a-chat-of-the-machine')).toEqual(['local']);

    await server.mcpPart.erase(home);
    expect(await offered(await chatThere(server, home))).toEqual([]);
    expect(await offered(await chatThere(server, other))).toEqual(['linear']);
    expect([...server.mcp.keychain.items.keys()]).toEqual([
      `geniro.mcp|${mcpServerId(listOfMac(other), 'linear')}`,
    ]);
  });

  it('lets an agent there read the servers of its chat and sends it to the Mac to change them', async () => {
    await linearWithKey('Bearer lin-key');
    await sync();
    const runId = await chatThere(server, home);
    const read = await server.mcp.agentTools.read(runId, {});
    expect(read.ok && read.list.servers).toMatchObject([
      { name: 'linear', where: 'global' },
    ]);
    await putServer(mac.mcp.store, PROJECT, 'search', {
      kind: 'command',
      command: 'no-such-program-here',
    });
    await sync();
    for (const name of ['linear', 'search']) {
      await expect(
        server.mcp.agentTools.check(runId, { name }),
      ).resolves.toMatchObject({ ok: true, server: { name } });
    }
    await expect(
      server.mcp.agentTools.check(runId, { name: 'search', scope: 'global' }),
    ).resolves.toMatchObject({ ok: false, code: 'MCP_SERVER_NOT_FOUND' });
    expect(server.mcp.agentTools.keptElsewhere(runId)).toMatchObject({
      code: 'MCP_SERVERS_ON_THE_MAC',
    });
    expect(server.mcp.agentTools.keptElsewhere('its-own-chat')).toBeNull();
  });
});
