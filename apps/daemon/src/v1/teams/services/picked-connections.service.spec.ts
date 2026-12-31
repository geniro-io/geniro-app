import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentMcpService } from '../../agents/services/agent-mcp.service';
import { AgentKind } from '../../runs/runs.types';
import type { TeamMember } from '../teams.types';
import { poolMemberNode } from '../utils/agent-pool';
import { PickedConnectionsService } from './picked-connections.service';
import { TeamStoreService } from './team-store.service';

/** What the two accounts have connected; the agent app lists them in no order of ours. */
const ACCOUNTS: Record<string, string[]> = {
  '': ['notes', 'figma', 'linear'],
  '/work': ['notes', 'gmail'],
};

const agentYaml = (extra: string): string =>
  `name: Ada\nagent: claude\napproval: auto\n${extra}`;

describe('lists of picked connections an earlier version wrote', () => {
  let teamsDir: string;
  let agentsDir: string;
  let store: TeamStoreService;
  let accounts: Record<string, string[] | null>;
  let asked: string[];
  let signIns: AccountSignIns;

  beforeEach(async () => {
    teamsDir = join(await mkdtemp(join(tmpdir(), 'picked-')), 'teams');
    agentsDir = `${teamsDir}-agents`;
    await mkdir(teamsDir, { recursive: true });
    await mkdir(agentsDir, { recursive: true });
    store = new TeamStoreService({ teamsDir });
    accounts = { ...ACCOUNTS };
    asked = [];
    signIns = new AccountSignIns();
    signIns.workedOn(AgentKind.Claude, null);
    signIns.workedOn(AgentKind.Claude, '/work');
  });

  const agent = (id: string, source: string): Promise<void> =>
    writeFile(join(agentsDir, `${id}.agent.yaml`), source);
  const team = (slug: string, source: string): Promise<void> =>
    writeFile(join(teamsDir, `${slug}.team.yaml`), source);
  const agentFile = async (id: string): Promise<Record<string, unknown>> =>
    parse(
      await readFile(join(agentsDir, `${id}.agent.yaml`), 'utf8'),
    ) as Record<string, unknown>;
  const service = (): PickedConnectionsService =>
    new PickedConnectionsService(
      store,
      {
        everyNameOf: (_agent: string, configDir: string | null) => {
          asked.push(configDir ?? '');
          return Promise.resolve(accounts[configDir ?? ''] ?? null);
        },
      } as unknown as AgentMcpService,
      {
        for: (kind: string) => ({
          getConfig: () => ({
            mcp: {
              allowListUnavailableReason:
                kind === 'claude' ? null : 'It has no such list.',
            },
          }),
        }),
      } as unknown as AgentAdapterRegistry,
      signIns,
    );
  const settle = (): Promise<string[]> => service().settle();

  it('keeps what was picked on and the rest off, and leaves later connections to load by themselves', async () => {
    await agent(
      'ada',
      agentYaml('mcpDisabled: [linear]\nmcpAllowed: [notes, linear]\n'),
    );
    expect(await settle()).toEqual(['ada']);
    const { mcpAllowed, mcpDisabled } = await agentFile('ada');
    expect(mcpAllowed).toBeUndefined();
    expect(mcpDisabled).toEqual(['linear', 'figma']);
    // The file as it was is kept, and a second start finds nothing to do.
    const [copy] = await readdir(join(agentsDir, '.backups'));
    expect(
      await readFile(join(agentsDir, '.backups', copy!), 'utf8'),
    ).toContain('mcpAllowed');
    asked = [];
    expect(await settle()).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('keeps the list in force while its account cannot be read', async () => {
    accounts[''] = null;
    const before = agentYaml('mcpAllowed: [notes]\n');
    await agent('ada', before);
    expect(await settle()).toEqual([]);
    expect(await readFile(join(agentsDir, 'ada.agent.yaml'), 'utf8')).toBe(
      before,
    );
  });

  it('keeps the list in force while its account names nothing that was picked', async () => {
    accounts[''] = [];
    await agent('ada', agentYaml('mcpAllowed: [notes]\n'));

    expect(await settle()).toEqual([]);

    expect((await agentFile('ada')).mcpAllowed).toEqual(['notes']);
  });

  it('waits for the account to sign in, since signed out it lists less than it has', async () => {
    signIns.lapsedOn(AgentKind.Claude, null);
    await agent('ada', agentYaml('mcpAllowed: [notes]\n'));
    const running = service();
    running.onApplicationBootstrap();
    expect(await running.settle()).toEqual([]);
    expect(asked).toEqual([]);

    signIns.workedOn(AgentKind.Claude, null);

    await vi.waitFor(async () =>
      expect((await agentFile('ada')).mcpDisabled).toEqual(['figma', 'linear']),
    );
    running.onModuleDestroy();
  });

  it('turns nothing on for a team or an agent that stood on the list with switches of its own', async () => {
    await agent('ada', agentYaml('mcpAllowed: [notes]\n'));
    await agent(
      'ada-shop',
      'name: Ada shop\nbasedOn: ada\nchanges:\n  mcpDisabled: [notes]\n',
    );
    await agent('bob', agentYaml('mcpAllowed: [notes]\n'));
    await team(
      'dev',
      `name: Dev
lead: ada
members:
  - id: ada
    uses: ada
    changes:
      mcpDisabled: [linear]
  - id: free
    uses: bob
    changes:
      mcpAllowed: null
  - id: shop
    uses: ada-shop
`,
    );
    await team(
      'dev-web',
      `name: Dev web
project: p1
basedOn: dev
changes:
  members:
    ada:
      settings: { configDir: /work }
`,
    );
    const offIn = async (slug: string): Promise<Record<string, unknown>> =>
      Object.fromEntries(
        (await store.get(slug)).team.members.map((member) => [
          member.id,
          [member.mcpAllowed, [...(member.mcpDisabled ?? [])].sort()],
        ]),
      );
    await settle();
    expect(await offIn('dev')).toEqual({
      ada: [undefined, ['figma', 'linear']],
      free: [undefined, []],
      shop: [undefined, ['figma', 'linear', 'notes']],
    });
    // Another account holds other connections, so what is off there is named anew.
    expect(await offIn('dev-web')).toEqual({
      ada: [undefined, ['gmail', 'linear']],
      free: [undefined, []],
      shop: [undefined, ['figma', 'linear', 'notes']],
    });
  });

  it('turns a backup’s list into what stays off on that account alone', async () => {
    await agent(
      'ada',
      agentYaml(
        'mcpDisabled: [linear]\npool:\n  - agent: claude\n    configDir: /work\n    mcpAllowed: [notes]\n  - agent: codex\n    mcpAllowed: [notes]\n',
      ),
    );
    await settle();
    const member = { id: 'ada', ...(await store.agents.get('ada')).agent };
    const offOn = (slot: number): TeamMember['mcpDisabled'] =>
      poolMemberNode(member, slot)?.mcpDisabled;
    expect(offOn(1)).toEqual(['linear']);
    expect(offOn(2)).toEqual(['linear', 'gmail']);
    // Codex never applied the list, so nothing it loads goes off with it.
    expect(offOn(3)).toEqual(['linear']);
  });

  it('writes nothing while another file cannot be read, since it may stand on the list', async () => {
    const before = agentYaml('mcpAllowed: [notes]\n');
    await agent('ada', before);
    await team('broken', 'name: [');
    expect(await settle()).toEqual([]);
    expect(await readFile(join(agentsDir, 'ada.agent.yaml'), 'utf8')).toBe(
      before,
    );
  });
});
