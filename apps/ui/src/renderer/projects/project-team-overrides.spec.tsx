// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountRoots } from '../__tests__/mount-into-document';
import type * as daemonApiModule from '../daemon-api';
import { ProjectPageSlotsContext } from './project-page-slots';

const teamsApi = vi.hoisted(() => ({
  getTeam: vi.fn(),
  getTeamOverlay: vi.fn(),
  saveTeamOverlay: vi.fn(),
  deleteTeamOverlay: vi.fn(),
  readTeamHealth: vi.fn(),
  measureInstructionSizes: vi.fn(),
}));
const agentsApi = vi.hoisted(() => ({ listAgentMcpServers: vi.fn() }));
const capabilitiesApi = vi.hoisted(() => ({ getCapabilities: vi.fn() }));

vi.mock('../daemon-api', async (importOriginal) => ({
  ...(await importOriginal<typeof daemonApiModule>()),
}));

const { withVocabulary } = await import('../__tests__/agent-vocabulary-api');
const { ProjectTeamOverrides } = await import('./project-team-overrides');
const { ProjectTeamScope } = await import('./project-team-scope');
const { projectTeamInstructionsOf } =
  await import('./project-team-instructions');

type ScopeProps = Omit<
  React.ComponentProps<typeof ProjectTeamScope>,
  'children'
> &
  Pick<
    React.ComponentProps<typeof ProjectTeamOverrides>,
    'projectName' | 'projectFolder' | 'onOpenTeam'
  > & {
    /** Which tab's part to draw: Who runs it, or the team's rows of the Instructions list. */
    part?: 'who' | 'instructions';
  };

/** The page's Who runs it part over the scope that reads the team and the overlay, as the project's page draws it. */
function Scoped({
  projectName,
  projectFolder,
  onOpenTeam,
  part = 'who',
  ...scope
}: ScopeProps): React.JSX.Element {
  return (
    <ProjectTeamScope {...scope}>
      {(state) =>
        part === 'instructions' ? (
          <ul data-slot="team-instruction-rows">
            {projectTeamInstructionsOf(state, projectName)?.rows}
          </ul>
        ) : (
          <ProjectTeamOverrides
            scope={state}
            projectId={scope.projectId}
            projectName={projectName}
            projectFolder={projectFolder}
            apis={scope.apis}
            picker={null}
            onOpenTeam={onOpenTeam}
          />
        )
      }
    </ProjectTeamScope>
  );
}

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const apis = {
  teams: teamsApi,
  capabilities: capabilitiesApi,
  mcpRegistry: {
    listMcpRegistryServers: async () => ({ servers: [], projectDisabled: [] }),
  },
  agents: withVocabulary({
    listAgentModels: async () => [],
    listAgentEfforts: async () => ({ efforts: [], unavailableReason: null }),
    listAgentContextWindows: async () => ({
      windows: [],
      unavailableReason: null,
      unavailableKind: null,
    }),
    listAgentModelParameters: async () => ({
      parameters: [],
      unavailableReason: null,
    }),
    listAgentMcpServers: agentsApi.listAgentMcpServers,
  }),
} as unknown as React.ComponentProps<typeof ProjectTeamOverrides>['apis'];

const server = (name: string): unknown => ({
  name,
  target: null,
  transport: 'stdio',
  status: 'connected',
  detail: null,
  scope: 'user',
  shadowsUser: false,
  disabled: false,
  toggleUnavailableReason: null,
  signInUnavailableReason: null,
  approveUnavailableReason: null,
  turnToggleUnavailableReason: null,
});

const crew = (member: Record<string, unknown> = {}): unknown => ({
  name: 'Crew',
  members: [
    {
      id: 'lead',
      name: 'Lead',
      agent: 'claude',
      approval: 'auto',
      instructions: 'Plan it.',
      ...member,
    },
  ],
  triggers: [{ kind: 'first-message', member: 'lead' }],
  instructionBlocks: [],
});

const overlayWire = (overlay: Record<string, unknown>): unknown => ({
  slug: 'crew',
  projectId: 'p1',
  overlay,
  hash: 'o-1',
  orphans: [],
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let sheet: HTMLDivElement | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  window.geniro = createPreloadStub();
  capabilitiesApi.getCapabilities.mockResolvedValue({
    agents: [],
    approvals: [],
    configDirs: [],
    interactiveTerminals: [],
    modelEfforts: [],
    options: [],
    followUps: [],
    mcpAllowLists: [
      {
        agent: 'claude',
        unavailableReason: null,
        accountConnectorPrefix: null,
      },
    ],
  });
  agentsApi.listAgentMcpServers.mockResolvedValue({
    servers: [server('codegraph'), server('linear')],
    plugins: [],
    unavailableReason: null,
    interactiveOnlyNote: null,
    pending: false,
  });
  teamsApi.saveTeamOverlay.mockImplementation(async ({ saveTeamOverlayDto }) =>
    overlayWire(saveTeamOverlayDto.overlay),
  );
  teamsApi.deleteTeamOverlay.mockResolvedValue({ deleted: true });
  teamsApi.readTeamHealth.mockResolvedValue({
    slug: 'crew',
    checkedAt: '2026-11-03T10:00:00.000Z',
    blocking: false,
    team: [],
    members: [],
  });
  teamsApi.measureInstructionSizes.mockResolvedValue({
    members: [],
    blocks: [],
  });
});

afterEach(() => {
  sheet?.remove();
  sheet = null;
  vi.useRealTimers();
  vi.clearAllMocks();
});

const openRoot = mountRoots();

async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1500);
  });
}

async function mountWith(
  member: Record<string, unknown>,
  overlay: Record<string, unknown>,
  part: 'who' | 'instructions' = 'who',
): Promise<void> {
  teamsApi.getTeam.mockResolvedValue({
    slug: 'crew',
    hash: 'team-1',
    team: crew(member),
  });
  teamsApi.getTeamOverlay.mockResolvedValue(overlayWire(overlay));
  container = document.createElement('div');
  sheet = document.createElement('div');
  document.body.append(container, sheet);
  root = openRoot(container).root;
  await act(async () => {
    root!.render(
      <ProjectPageSlotsContext.Provider value={{ sheet }}>
        <Scoped
          projectId="p1"
          projectName="Billing API"
          projectFolder="/work/billing"
          slug="crew"
          apis={apis}
          chatWorking={false}
          reloadKey={0}
          flushRef={{ current: null }}
          onOpenTeam={() => undefined}
          part={part}
        />
      </ProjectPageSlotsContext.Provider>,
    );
  });
  await settle();
  if (part === 'instructions') {
    return;
  }
  await act(async () => {
    container!
      .querySelector<HTMLButtonElement>(
        '[data-slot="person-card"] button[aria-label^="Open "]',
      )!
      .click();
  });
  await settle();
}

async function typeInBlock(blockId: string, text: string): Promise<void> {
  await act(async () => {
    container!
      .querySelector<HTMLButtonElement>(
        `[data-block-id="${blockId}"] button[aria-expanded="false"]`,
      )!
      .click();
  });
  const field = container!.querySelector<HTMLTextAreaElement>(
    `#block-${blockId}-text`,
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function openView(view: string): Promise<void> {
  await act(async () =>
    sheet!.querySelector<HTMLButtonElement>(`[data-view="${view}"]`)!.click(),
  );
  await settle();
}

const button = (label: string): HTMLButtonElement | undefined =>
  [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
    (candidate) =>
      candidate.textContent?.trim() === label ||
      candidate.getAttribute('aria-label')?.startsWith(label),
  );

async function press(label: string): Promise<void> {
  await act(async () => button(label)!.click());
  await settle();
}

const savedLead = (): unknown =>
  (
    teamsApi.saveTeamOverlay.mock.lastCall![0] as {
      saveTeamOverlayDto: { overlay: { members: Record<string, unknown> } };
    }
  ).saveTeamOverlayDto.overlay.members.lead;

describe('ProjectTeamOverrides — the MCP allow list', () => {
  it('overrides a team without a list with the servers that load now', async () => {
    await mountWith({}, {});
    await openView('tools');
    await press('Only picked');
    expect(savedLead()).toEqual({ mcpAllowed: ['codegraph', 'linear'] });
  });

  it('lists the project folder’s own servers, so one can be kept on the list', async () => {
    agentsApi.listAgentMcpServers.mockImplementation(
      async ({ cwd }: { cwd?: string }) => ({
        servers:
          cwd === '/work/billing'
            ? [
                server('codegraph'),
                { ...(server('billing-db') as object), scope: 'project' },
              ]
            : [server('codegraph')],
        plugins: [],
        unavailableReason: null,
        interactiveOnlyNote: null,
        pending: false,
      }),
    );
    await mountWith({ mcpAllowed: ['codegraph'] }, {});

    await openView('tools');
    expect(agentsApi.listAgentMcpServers).toHaveBeenCalledWith(
      expect.objectContaining({ agent: 'claude', cwd: '/work/billing' }),
      expect.anything(),
    );
    await press('billing-db in the list');
    expect(savedLead()).toEqual({ mcpAllowed: ['codegraph', 'billing-db'] });
  });

  it('overrides the team’s list with null for every server in this project', async () => {
    await mountWith({ mcpAllowed: ['codegraph'] }, {});
    await openView('tools');
    expect(document.body.textContent).toContain('Only picked');
    await press('All');
    expect(savedLead()).toEqual({ mcpAllowed: null });
  });
});

describe('ProjectTeamOverrides — the member sheet in project mode', () => {
  it('keeps the extra instructions typed while the overlay is read back after a chat turn', async () => {
    await mountWith({}, {});
    await openView('extra');
    const reread = Promise.withResolvers<ReturnType<typeof overlayWire>>();
    teamsApi.getTeamOverlay.mockImplementationOnce(() => reread.promise);
    await act(async () => {
      root!.render(
        <ProjectPageSlotsContext.Provider value={{ sheet: sheet! }}>
          <Scoped
            projectId="p1"
            projectName="Billing API"
            projectFolder="/work/billing"
            slug="crew"
            apis={apis}
            chatWorking={false}
            reloadKey={1}
            flushRef={{ current: null }}
            onOpenTeam={() => undefined}
          />
        </ProjectPageSlotsContext.Provider>,
      );
    });
    const field = sheet!.querySelector<HTMLTextAreaElement>(
      '#member-project-instructions',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(field, 'Run the billing suite.');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await act(async () => {
      reread.resolve(
        overlayWire({
          members: { lead: { extraInstructions: 'From the chat.' } },
        }),
      );
    });
    await settle();

    expect(
      sheet!.querySelector<HTMLTextAreaElement>('#member-project-instructions')!
        .value,
    ).toBe('Run the billing suite.');
    expect(savedLead()).toEqual({
      extraInstructions: 'Run the billing suite.',
    });
  });

  it('reopens the extra instructions on what was saved, so typing again does not bring back older text', async () => {
    await mountWith(
      {},
      { members: { lead: { extraInstructions: 'Use CI.' } } },
    );
    await openView('extra');
    const field = (): HTMLTextAreaElement =>
      sheet!.querySelector<HTMLTextAreaElement>(
        '#member-project-instructions',
      )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(field(), 'Use CI. Then deploy.');
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
    expect(savedLead()).toEqual({ extraInstructions: 'Use CI. Then deploy.' });

    await press('Back to Lead');
    await openView('extra');

    expect(field().value).toBe('Use CI. Then deploy.');
  });

  it('writes a project-only block’s text typed just before the page is left', async () => {
    await mountWith(
      {},
      {
        instructionBlocks: [
          { id: 'ob1', title: 'Billing', text: 'Old', audience: 'everyone' },
        ],
      },
      'instructions',
    );
    await typeInBlock('ob1', 'Run the billing suite.');
    expect(teamsApi.saveTeamOverlay).not.toHaveBeenCalled();

    act(() => root?.unmount());
    root = null;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    const sent = (
      teamsApi.saveTeamOverlay.mock.lastCall![0] as {
        saveTeamOverlayDto: {
          overlay: { instructionBlocks: { id: string; text: string }[] };
        };
      }
    ).saveTeamOverlayDto.overlay.instructionBlocks;
    expect(sent).toEqual([
      expect.objectContaining({ id: 'ob1', text: 'Run the billing suite.' }),
    ]);
  });

  it('writes the extra instructions typed just before the page is left, though the pause never came', async () => {
    await mountWith({}, {});
    await openView('extra');
    const field = sheet!.querySelector<HTMLTextAreaElement>(
      '#member-project-instructions',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(field, 'Run the billing suite.');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(teamsApi.saveTeamOverlay).not.toHaveBeenCalled();

    act(() => root?.unmount());
    root = null;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(savedLead()).toEqual({
      extraInstructions: 'Run the billing suite.',
    });
  });
});

describe('ProjectTeamOverrides — comparing with the team', () => {
  const CREW = {
    name: 'Crew',
    members: [
      {
        id: 'lead',
        name: 'Lead',
        agent: 'claude',
        approval: 'auto',
        model: 'opus',
        pool: [{ agent: 'claude' }, { agent: 'codex' }],
      },
      { id: 'qa', name: 'QA', agent: 'claude', approval: 'auto' },
      { id: 'docs', name: 'Docs', agent: 'claude', approval: 'auto' },
    ],
    triggers: [{ kind: 'first-message', member: 'lead' }],
    instructionBlocks: [],
  };
  const OVERLAY = {
    members: {
      lead: { settings: { model: 'sonnet' }, extraInstructions: 'Use CI.' },
      qa: { settings: { effort: 'max' } },
      docs: { extraInstructions: 'Short pages.' },
    },
    instructionBlocks: [
      { id: 'ob1', title: 'Billing', text: 'Ledger', audience: 'everyone' },
    ],
  };

  async function openCompare(
    overlay: Record<string, unknown> = OVERLAY,
    qa: Record<string, unknown> = {},
  ): Promise<void> {
    teamsApi.getTeam.mockResolvedValue({
      slug: 'crew',
      hash: 'team-1',
      team: {
        ...CREW,
        members: CREW.members.map((member) =>
          member.id === 'qa' ? { ...member, ...qa } : member,
        ),
      },
    });
    teamsApi.getTeamOverlay.mockResolvedValue(overlayWire(overlay));
    container = document.createElement('div');
    sheet = document.createElement('div');
    document.body.append(container, sheet);
    root = openRoot(container).root;
    await act(async () => {
      root!.render(
        <ProjectPageSlotsContext.Provider value={{ sheet }}>
          <Scoped
            projectId="p1"
            projectName="Billing API"
            projectFolder="/work/billing"
            slug="crew"
            apis={apis}
            chatWorking={false}
            reloadKey={0}
            flushRef={{ current: null }}
            onOpenTeam={() => undefined}
          />
        </ProjectPageSlotsContext.Provider>,
      );
    });
    await settle();
    await press('Compare with team');
  }

  async function confirm(label: string): Promise<void> {
    const press = [...document.body.querySelectorAll('button')].find(
      (candidate) => candidate.textContent === label,
    );
    await act(async () => press!.click());
    await settle();
  }

  const rows = (): Element[] => [
    ...document.body.querySelectorAll('[data-slot="compare-row"]'),
  ];
  const saved = (): unknown =>
    (
      teamsApi.saveTeamOverlay.mock.lastCall![0] as {
        saveTeamOverlayDto: { overlay: unknown };
      }
    ).saveTeamOverlayDto.overlay;

  it('writes the effort every Claude member takes with a capital letter', async () => {
    await openCompare({ allMembers: { claude: { effort: 'high' } } });

    expect(rows()[0]!.textContent).toContain('members');
    expect(rows()[0]!.textContent).toContain('High');
  });

  it('draws each member once, whatever backups they have', async () => {
    await openCompare();
    expect(
      [
        ...container!.querySelectorAll(
          '[data-slot="person-card"] button[aria-label^="Open "]',
        ),
      ].map((card) => card.getAttribute('aria-label')),
    ).toEqual(['Open Lead', 'Open QA', 'Open Docs']);
  });

  it('names the project’s own instruction blocks, though every setting is the team’s', async () => {
    await openCompare({ instructionBlocks: OVERLAY.instructionBlocks });
    expect(
      document.body.querySelector('[data-slot="compare-same"]'),
    ).toBeNull();
    expect(rows()).toHaveLength(1);
    expect(button('Reset all to team')).toBeUndefined();
  });

  const changesOf = (row: number): string[] =>
    [...rows()[row]!.querySelectorAll('[aria-label="becomes"]')].map(
      (arrow) =>
        `${arrow.previousElementSibling!.textContent} → ${arrow.nextElementSibling!.textContent}`,
    );

  it('names every setting a reset drops, on another CLI and model too', async () => {
    await openCompare({
      members: {
        lead: {
          settings: {
            agent: 'codex',
            model: 'gpt-6',
            effort: 'high',
            contextWindow: '1M',
            configDir: '/home/me/.codex-work',
            autoCompactPercent: 70,
            modelParameters: { fastMode: 'true' },
          },
        },
      },
    });

    expect(rows()).toHaveLength(1);
    expect(changesOf(0)).toEqual([
      'claude · opus → codex · gpt-6',
      'Default effort → High',
      'Default window → 1M',
      'Default fast mode → Fast mode on',
      'Default profile → .codex-work',
      'Auto-compact off → Auto-compact 70%',
    ]);
  });

  const backupsOf = (row: number): string[] =>
    [...rows()[row]!.querySelectorAll('[data-slot="compare-backup"]')].map(
      (backup) => backup.textContent,
    );

  it('names what an added and a dropped backup run and set for themselves, so a reset loses nothing unseen', async () => {
    await openCompare(
      {
        members: {
          qa: {
            pool: [
              {
                agent: 'claude',
                model: 'haiku',
                effort: 'high',
                configDir: '/home/me/.claude-work',
                autoCompactPercent: 70,
                modelParameters: { codeMode: 'true' },
              },
              {
                agent: 'claude',
                model: 'sonnet',
                configDir: '/home/me/.claude-spare',
                approval: 'ask',
                mcpAllowed: ['codegraph'],
                mcpDisabled: ['linear'],
              },
            ],
          },
        },
      },
      { pool: [{ agent: 'codex', model: 'gpt-6', approval: 'acceptEdits' }] },
    );

    expect(backupsOf(0)).toEqual([
      '.claude-work addedclaude · haiku · High · Code mode on · Auto\u2011compact 70%',
      '.claude-spare addedclaude · sonnet · Ask · Only codegraph · linear off',
      'Default removedcodex · gpt-6 · Accept edits',
    ]);
  });

  it('names what a backup on the same account ran and runs, its servers and approvals too', async () => {
    const spare = { agent: 'claude', configDir: '/home/me/.claude-spare' };
    await openCompare(
      {
        members: {
          qa: {
            pool: [
              { ...spare, model: 'sonnet', approval: 'acceptEdits' },
              { agent: 'codex', mcpAllowed: ['codegraph'] },
            ],
          },
        },
      },
      { pool: [spare, { agent: 'codex' }] },
    );

    expect(backupsOf(0)).toEqual([
      '.claude-spare changedclaude · Default modelclaude · sonnet · Accept edits',
      'Default changedcodex · Default modelcodex · Default model · Only codegraph',
    ]);
  });

  it('names the servers that differ when as many are off on both sides', async () => {
    await openCompare(
      { members: { qa: { mcpDisabled: ['linear'] } } },
      { mcpDisabled: ['codegraph'] },
    );

    expect(changesOf(0)).toEqual(['codegraph off → linear off']);
  });

  it('resets one person’s settings and leaves the others, and every text written for the project', async () => {
    await openCompare();
    expect(rows()).toHaveLength(4);
    expect(button('Reset Docs to the team')).toBeUndefined();

    await press('Reset Lead to the team');
    expect(teamsApi.saveTeamOverlay).not.toHaveBeenCalled();
    await confirm('Reset');

    expect(saved()).toEqual({
      members: {
        lead: { extraInstructions: 'Use CI.' },
        qa: { settings: { effort: 'max' } },
        docs: { extraInstructions: 'Short pages.' },
      },
      instructionBlocks: OVERLAY.instructionBlocks,
    });
  });

  it('resets everyone only after asking, and keeps every text written for the project', async () => {
    await openCompare();
    await press('Reset all to team');
    expect(teamsApi.saveTeamOverlay).not.toHaveBeenCalled();
    await confirm('Reset all');

    expect(saved()).toEqual({
      members: {
        lead: { extraInstructions: 'Use CI.' },
        docs: { extraInstructions: 'Short pages.' },
      },
      instructionBlocks: OVERLAY.instructionBlocks,
    });
  });
});

describe('ProjectTeamOverrides — settings that cannot be read', () => {
  it('says why, offers Retry and stops saying it loads, then draws them once they read', async () => {
    teamsApi.getTeam.mockResolvedValue({
      slug: 'crew',
      hash: 'team-1',
      team: crew({}),
    });
    teamsApi.getTeamOverlay.mockRejectedValueOnce(
      new Error(
        'daemon GET /v1/teams/crew/overlays/p1 failed (400): {"statusCode":400,"message":"broken settings for the team","fields":[{"name":"detail","path":"detail","message":"~/overlays/crew/p1.overlay.yaml"}]}',
      ),
    );
    teamsApi.getTeamOverlay.mockResolvedValue(overlayWire({}));
    container = document.createElement('div');
    sheet = document.createElement('div');
    document.body.append(container, sheet);
    root = openRoot(container).root;
    await act(async () => {
      root!.render(
        <ProjectPageSlotsContext.Provider value={{ sheet }}>
          <Scoped
            projectId="p1"
            projectName="Billing API"
            projectFolder="/work/billing"
            slug="crew"
            apis={apis}
            chatWorking={false}
            reloadKey={0}
            flushRef={{ current: null }}
            onOpenTeam={() => undefined}
          />
        </ProjectPageSlotsContext.Provider>,
      );
    });
    await settle();

    expect(container.querySelector('[data-slot="loading-state"]')).toBeNull();
    expect(
      container.querySelector('[data-slot="load-failed"]')?.textContent,
    ).toContain('broken settings for the team');
    expect(container.textContent).not.toContain('p1.overlay.yaml');

    await press('Details');
    expect(container.textContent).toContain('~/overlays/crew/p1.overlay.yaml');

    await press('Retry');

    expect(container.querySelector('[data-slot="load-failed"]')).toBeNull();
    expect(container.querySelector('[data-slot="person-card"]')).not.toBeNull();
  });
});

describe('ProjectTeamOverrides — the save state the page reads', () => {
  it('reports a refused overlay write as failed, and a retry that saves again', async () => {
    teamsApi.getTeam.mockResolvedValue({
      slug: 'crew',
      hash: 'team-1',
      team: crew({}),
    });
    teamsApi.getTeamOverlay.mockResolvedValue(
      overlayWire({
        instructionBlocks: [
          { id: 'ob1', title: 'Billing', text: 'Old', audience: 'everyone' },
        ],
      }),
    );
    teamsApi.saveTeamOverlay.mockRejectedValueOnce(
      new Error(
        'daemon PUT /v1/teams/crew/overlays/p1 failed (500): {"statusCode":500}',
      ),
    );
    const reports: ({
      status: { get: () => string };
      retry: () => Promise<unknown>;
    } | null)[] = [];
    container = document.createElement('div');
    sheet = document.createElement('div');
    document.body.append(container, sheet);
    root = openRoot(container).root;
    const draw = (): Promise<void> =>
      act(async () => {
        root!.render(
          <ProjectPageSlotsContext.Provider value={{ sheet }}>
            <Scoped
              projectId="p1"
              projectName="Billing API"
              projectFolder="/work/billing"
              slug="crew"
              apis={apis}
              chatWorking={false}
              reloadKey={0}
              flushRef={{ current: null }}
              onSaveChange={(save) => reports.push(save)}
              onOpenTeam={() => undefined}
              part="instructions"
            />
          </ProjectPageSlotsContext.Provider>,
        );
      });
    await draw();
    await settle();
    await typeInBlock('ob1', 'Run the billing suite.');
    await settle();

    const latest = reports.at(-1)!;
    expect(latest.status.get()).toBe('failed');

    await act(async () => {
      await latest.retry();
    });
    await settle();
    expect(latest.status.get()).toBe('saved');
  });
});
