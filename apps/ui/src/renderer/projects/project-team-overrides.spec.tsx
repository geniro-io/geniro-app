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
        '[data-slot="member-row"] button[aria-label^="Open "]',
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

    expect(agentsApi.listAgentMcpServers).toHaveBeenCalledWith(
      expect.objectContaining({ agent: 'claude', cwd: '/work/billing' }),
      expect.anything(),
    );
    await press('billing-db in the list');
    expect(savedLead()).toEqual({ mcpAllowed: ['codegraph', 'billing-db'] });
  });

  it('overrides the team’s list with null for every server in this project', async () => {
    await mountWith({ mcpAllowed: ['codegraph'] }, {});
    expect(document.body.textContent).toContain('Only picked');
    await press('All');
    expect(savedLead()).toEqual({ mcpAllowed: null });
  });

  it('marks an override, names the team’s value and resets to the team’s list', async () => {
    await mountWith(
      { mcpAllowed: ['codegraph'] },
      { members: { lead: { mcpAllowed: null } } },
    );
    expect(document.body.textContent).toContain('Team: only codegraph');
    await press('Reset Loads to the team');
    expect(savedLead()).toBeUndefined();
  });
});

describe('ProjectTeamOverrides — the member sheet in project mode', () => {
  it('reads the team’s role and instructions, and edits only the extra instructions for the project', async () => {
    await mountWith({ role: 'Reviews code.', instructions: 'Be brief.' }, {});
    expect(sheet!.querySelector('#member-name')).toBeNull();
    expect(sheet!.textContent).toContain('Reviews code.');
    expect(sheet!.textContent).toContain('Extra for Billing API');
    expect(sheet!.querySelector('#member-project-instructions')).not.toBeNull();
    expect(
      [
        ...sheet!.querySelectorAll<HTMLButtonElement>(
          '[data-slot="member-sheet-jumps"] button',
        ),
      ].map((jump) => jump.textContent),
    ).toEqual(['Runs on', 'Instructions', 'Tools', 'Results']);
    expect(sheet!.querySelector('[data-section="results"]')).not.toBeNull();
  });

  it('keeps the extra instructions typed while the overlay is read back after a chat turn', async () => {
    await mountWith({}, {});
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

describe('ProjectTeamOverrides — before the team is read', () => {
  it('names what loads while the team and its overlay are unanswered', async () => {
    teamsApi.getTeam.mockReturnValue(
      new Promise(() => {
        // never settles
      }),
    );
    teamsApi.getTeamOverlay.mockReturnValue(
      new Promise(() => {
        // never settles
      }),
    );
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

    expect(
      container.querySelector('[data-slot="loading-state"]'),
    ).not.toBeNull();
    expect(container.textContent).toContain('Loading the team…');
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
    expect(container.querySelector('[data-slot="member-row"]')).not.toBeNull();
  });
});

describe('ProjectTeamOverrides — settings that break after they were read', () => {
  const brokenRead = (): Error =>
    new Error(
      'daemon GET /v1/teams/crew/overlays/p1 failed (400): {"statusCode":400,"message":"Project “Billing API”: team “Crew” settings can’t be read.","fields":[{"name":"detail","path":"detail","message":"~/overlays/crew/p1.overlay.yaml\\nYAML parse error: x"}]}',
    );

  async function readBackAgain(): Promise<void> {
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
    await settle();
  }

  it('keeps the sentence and puts the file and the parser line behind Details, over the settings already drawn', async () => {
    await mountWith({}, {});
    teamsApi.getTeamOverlay.mockRejectedValueOnce(brokenRead());

    await readBackAgain();

    expect(container!.querySelector('[data-slot="load-failed"]')).toBeNull();
    expect(container!.textContent).toContain(
      'Project “Billing API”: team “Crew” settings can’t be read.',
    );
    expect(container!.textContent).not.toContain('p1.overlay.yaml');

    await press('Details');

    expect(container!.textContent).toContain(
      '~/overlays/crew/p1.overlay.yaml\nYAML parse error: x',
    );
  });

  it('drops Details with the read it belonged to when a refused write replaces the sentence', async () => {
    await mountWith({}, {});
    teamsApi.getTeamOverlay.mockRejectedValueOnce(brokenRead());
    await readBackAgain();
    expect(button('Details')).toBeDefined();
    teamsApi.saveTeamOverlay.mockRejectedValueOnce(
      new Error(
        'daemon PUT /v1/teams/crew/overlays/p1 failed (500): {"statusCode":500,"message":"the disk is full"}',
      ),
    );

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
    await settle();

    expect(container!.textContent).not.toContain(
      'team “Crew” settings can’t be read.',
    );
    expect(container!.textContent).toContain('the disk is full');
    expect(button('Details')).toBeUndefined();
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
