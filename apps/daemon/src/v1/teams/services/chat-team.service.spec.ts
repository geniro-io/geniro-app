import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import type { OwnedCardHost } from '../../agents/chat.types';
import type { ItemDao } from '../../agents/dao/item.dao';
import type { NodeStateDao } from '../../agents/dao/node-state.dao';
import type { RunDao } from '../../agents/dao/run.dao';
import type { ChatService } from '../../agents/services/chat.service';
import type { Run } from '../../runs/entity/run.entity';
import { member, teamOf } from '../__tests__/team-builders';
import type {
  RunTeamChange,
  RunTeamChangeRequest,
  RunTeamProposal,
  RunTeamStartRequest,
  Team,
} from '../teams.types';
import { runTeamHashOf } from '../utils/team-snapshot';
import { ChatTeamService } from './chat-team.service';
import type { CliProfilesService } from './cli-profiles.service';
import type { RunTeamService } from './run-team.service';
import type { TeamExecutorService } from './team-executor.service';
import type { TeamHealthService } from './team-health.service';

interface Row {
  seq: number;
  kind: string;
  memberId: string;
  inCall: string | null;
  toolNameLower: string | null;
}

const RUN_TEAM = 'mcp__geniro__run_team';

const dev = {
  id: 'dev',
  name: 'Dev',
  role: 'Writes the code',
  task: 'Build it',
  instructions: 'Be exact',
  agent: 'claude' as const,
};

const MANIFEST = {
  agentKind: 'codex' as const,
  configDir: '/profiles/manifest',
  name: 'Manifest',
};

const WORK = {
  agentKind: 'codex' as const,
  configDir: '/profiles/work',
  name: 'Work',
};

const reviewer = {
  ...dev,
  id: 'reviewer',
  name: 'Reviewer',
  agent: 'codex' as const,
  model: 'gpt-6.3-astra',
  configDir: MANIFEST.configDir,
};

function chatRun(overrides: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    teamId: null,
    teamOrigin: null,
    teamSnapshot: null,
    teamDeparted: null,
    approval: 'plan',
    agentKind: 'claude',
    model: 'sonnet',
    effort: 'high',
    configDir: null,
    editsTeamSlug: null,
    editsProjectId: null,
    commandCenter: false,
    analysisSourceRunId: null,
    analysisTeamSlug: null,
    analysisPurpose: null,
    archivedAt: null,
    pendingQuestion: null,
    restartContinuation: null,
    ...overrides,
  } as unknown as Run;
}

function teamRunOf(runId: string, team: Team): Run {
  return chatRun({
    id: runId,
    teamId: `chat:${runId}`,
    teamOrigin: 'chat',
    teamSnapshot: JSON.stringify(team),
  });
}

const lead = member('agent', { name: 'This chat' });
const startRequest: RunTeamStartRequest = {
  summary: 'Build the feature',
  reason: 'The user asked for a team',
  plan: ['Read the spec', 'Build it'],
  team: { name: 'Builders', members: [dev] },
};

function startProposal(): RunTeamProposal {
  return {
    mode: 'run-start',
    team: teamOf([
      lead,
      member('dev', {
        name: 'Dev',
        role: 'Writes the code',
        agent: 'claude',
        approval: 'ask',
      }),
    ]),
    slug: '',
    summary: 'Build the feature',
    reason: 'The user asked for a team',
    autoAgents: [],
    plan: ['Read the spec', 'Build it'],
    lead: {
      memberId: 'agent',
      name: 'This chat',
      role: '',
      agent: 'claude',
      model: 'sonnet',
      profile: null,
      approval: 'ask',
    },
    members: [
      {
        member: {
          memberId: 'dev',
          name: 'Dev',
          role: 'Writes the code',
          agent: 'claude',
          model: null,
          profile: null,
          approval: 'ask',
        },
        task: 'Build it',
      },
    ],
  };
}

function changeProposal(changes: RunTeamChange[], team: Team): RunTeamProposal {
  return {
    mode: 'run-change',
    team,
    slug: 'run-1',
    summary: 'Change the team',
    reason: 'The user asked',
    autoAgents: [],
    baseHash: 'base-hash',
    changes,
    diff: { members: [] },
  } as unknown as RunTeamProposal;
}

function build() {
  const runs = new Map<string, Run>();
  let team = teamOf([
    lead,
    member('dev', { name: 'Dev', role: 'Writes the code', agent: 'claude' }),
  ]);
  let missing: string[] = [];
  let blockers: string[] = [];
  const rows: Row[] = [];
  const held: (() => Promise<void>)[] = [];

  const em = { fork: () => em } as unknown as EntityManager;
  const runDao = {
    getById: vi.fn(async (id: string) => runs.get(id) ?? null),
  } as unknown as RunDao;
  const itemDao = {
    rowsOfKindsBetween: vi.fn(
      async (_runId: string, kinds: string[], from: number) =>
        rows.filter((row) => kinds.includes(row.kind) && row.seq >= from),
    ),
  } as unknown as ItemDao;
  const chats = {
    promotionBlockers: vi.fn(async () => blockers),
    whenTurnEnds: vi.fn((_runId: string, action: () => Promise<void>) => {
      held.push(action);
    }),
    recordOwnedCardVerdict: vi.fn(async () => undefined),
    releaseForTeam: vi.fn(),
  } as unknown as ChatService;
  const executor = {
    assertRunnable: vi.fn(async () => undefined),
    promoteChat: vi.fn(async (runId: string, promoted: Team) => {
      runs.set(runId, teamRunOf(runId, promoted));
      team = promoted;
      return true;
    }),
    openChatTeamPass: vi.fn(async () => 7),
    changeRunTeam: vi.fn(async (_runId: string, next: Team) => ({
      status: 'changed' as const,
      reaches: 'now' as const,
      team: next,
      departed: [] as string[],
    })),
    writeRunNote: vi.fn(async () => undefined),
  } as unknown as TeamExecutorService;
  const runTeams = {
    teamOf: vi.fn(async () => team),
  } as unknown as RunTeamService;
  const health = {
    missingClis: vi.fn(async () => missing),
  } as unknown as TeamHealthService;
  const cards = {
    deliverOwnedCardVerdict: vi.fn(async () => undefined),
  } as unknown as OwnedCardHost & {
    deliverOwnedCardVerdict: ReturnType<typeof vi.fn>;
  };

  const worked = new Set<string>();
  const unfit = new Set<string>();
  const known = [MANIFEST, WORK];
  const profiles = {
    cardNameOf: (configDir: string) =>
      known.find((profile) => profile.configDir === configDir)?.name ??
      'folder',
    find: vi.fn(async (agent: string, value: string) => {
      const profile = known.find(
        (candidate) =>
          candidate.configDir === value && candidate.agentKind === agent,
      );
      return profile === undefined
        ? {
            ok: false,
            code: 'CONFIG_DIR_UNKNOWN',
            message: `no profile ${value}`,
          }
        : { ok: true, profile };
    }),
    modelFit: vi.fn(
      async (_agent: string, model: string, configDir: string | null) =>
        unfit.has(`${configDir ?? ''}\n${model}`)
          ? {
              ok: false,
              code: 'model_unavailable_for_profile',
              message: `the model "${model}" is not offered by this profile`,
            }
          : { ok: true },
    ),
  } as unknown as CliProfilesService & {
    modelFit: ReturnType<typeof vi.fn>;
  };
  const nodeStates = {
    getByRunNode: vi.fn(async (_runId: string, memberId: string) => ({
      agentSessionId: null,
      sessionIds: worked.has(memberId) ? '["session-1"]' : null,
    })),
  } as unknown as NodeStateDao;

  const service = new ChatTeamService(
    em,
    runDao,
    itemDao,
    chats,
    executor,
    runTeams,
    health,
    profiles,
    nodeStates,
  );
  return {
    service,
    worked,
    unfit,
    profiles,
    runs,
    rows,
    held,
    chats: chats as unknown as Record<string, ReturnType<typeof vi.fn>>,
    executor: executor as unknown as Record<string, ReturnType<typeof vi.fn>>,
    cards,
    setTeam: (next: Team) => {
      team = next;
    },
    setMissing: (next: string[]) => {
      missing = next;
    },
    setBlockers: (next: string[]) => {
      blockers = next;
    },
  };
}

describe('ChatTeamService.prepareStart', () => {
  it.each([
    [
      'an analysis',
      { analysisSourceRunId: 'src' },
      'an analysis cannot become a team',
    ],
    [
      'a builder chat',
      { editsTeamSlug: 'dev-team' },
      "a team's builder chat cannot become a team",
    ],
    [
      'a project chat',
      { editsProjectId: 'p1' },
      "a project's own chat cannot become a team",
    ],
    [
      'the command center',
      { commandCenter: true },
      'the command center cannot become a team',
    ],
    ['a team run', { teamId: 'chat:run-1' }, 'this chat already runs a team'],
  ])('refuses a start from %s', async (_name, overrides, message) => {
    const t = build();
    t.runs.set('run-1', chatRun(overrides));

    const result = await t.service.prepareStart('run-1', startRequest);

    expect(result).toEqual({ ok: false, code: 'NOT_STARTABLE_HERE', message });
  });

  it('refuses a start the chat cannot take now, listing each cause', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());
    t.setBlockers([
      'a turn of this chat is still running',
      'another card is waiting for the user — let them answer it first',
    ]);

    const result = await t.service.prepareStart('run-1', startRequest);

    expect(result).toEqual({
      ok: false,
      code: 'NOT_STARTABLE_NOW',
      message:
        'a turn of this chat is still running; another card is waiting for the user — let them answer it first',
    });
    expect(t.chats.promotionBlockers).toHaveBeenCalledWith(
      'run-1',
      null,
      false,
    );
  });

  it('refuses a start naming a CLI this Mac does not have', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());
    t.setMissing(['codex']);

    const result = await t.service.prepareStart('run-1', startRequest);

    expect(result).toEqual({
      ok: false,
      code: 'CLI_NOT_INSTALLED',
      message: 'not installed on this Mac: codex — pick an installed CLI',
    });
  });

  it("builds a run-start card led by the chat's own agent, with its settings and the chat's approval as a member's", async () => {
    const t = build();
    t.runs.set('run-1', chatRun());

    const result = await t.service.prepareStart('run-1', startRequest);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const proposal = result.proposal;
    expect(proposal).toMatchObject({
      mode: 'run-start',
      slug: '',
      plan: ['Read the spec', 'Build it'],
      lead: {
        memberId: 'agent',
        agent: 'claude',
        model: 'sonnet',
        approval: 'ask',
      },
      members: [
        { member: { memberId: 'dev', approval: 'ask' }, task: 'Build it' },
      ],
    });
    if (proposal.mode !== 'run-start') {
      return;
    }
    expect(proposal.team.members[0]).toMatchObject({
      id: 'agent',
      name: 'This chat',
      agent: 'claude',
      model: 'sonnet',
      effort: 'high',
      approval: 'ask',
    });
    expect(proposal.team.members[1]).toMatchObject({
      id: 'dev',
      approval: 'ask',
    });
    expect(proposal.team.triggers).toEqual([
      { kind: 'first-message', member: 'agent' },
    ]);
    expect(t.chats.promotionBlockers).toHaveBeenCalledWith(
      'run-1',
      null,
      false,
    );
  });
});

describe('ChatTeamService.prepareChange', () => {
  function teamRun(
    t: ReturnType<typeof build>,
    departed: string | null = null,
  ): Run {
    const team = teamOf([
      lead,
      member('dev', { name: 'Dev', role: 'Writes the code', agent: 'claude' }),
      member('qa', { name: 'QA', role: 'Tests', agent: 'claude' }),
    ]);
    t.setTeam(team);
    const run = teamRunOf('run-1', team);
    const stored = { ...run, teamDeparted: departed };
    t.runs.set('run-1', stored);
    return stored;
  }

  it('builds a change card for an add, with its diff and the base hash of the run copy', async () => {
    const t = build();
    const run = teamRun(t);
    const request: RunTeamChangeRequest = {
      summary: 'Add a reviewer',
      reason: 'More checks',
      edits: [
        {
          op: 'add',
          member: {
            id: 'rev',
            name: 'Rev',
            role: 'Reviews',
            task: 'Review it',
            instructions: 'Be strict',
            agent: 'claude',
          },
        },
      ],
    };

    const result = await t.service.prepareChange('run-1', request);

    expect(result.ok).toBe(true);
    if (!result.ok || result.proposal.mode !== 'run-change') {
      return;
    }
    expect(result.proposal.baseHash).toBe(runTeamHashOf(run.teamSnapshot));
    expect(result.proposal.changes).toEqual([
      {
        op: 'add',
        member: expect.objectContaining({ memberId: 'rev', name: 'Rev' }),
        task: 'Review it',
      },
    ]);
    expect(result.proposal.diff).toBeDefined();
  });

  it('builds a remove and an update, the update naming the fields that changed', async () => {
    const t = build();
    teamRun(t);

    const removed = await t.service.prepareChange('run-1', {
      summary: 's',
      reason: 'r',
      edits: [{ op: 'remove', memberId: 'qa' }],
    });
    expect(
      removed.ok &&
        removed.proposal.mode === 'run-change' &&
        removed.proposal.changes,
    ).toEqual([{ op: 'remove', memberId: 'qa', name: 'QA' }]);

    const updated = await t.service.prepareChange('run-1', {
      summary: 's',
      reason: 'r',
      edits: [{ op: 'update', memberId: 'dev', role: 'Reviews the code' }],
    });
    expect(
      updated.ok &&
        updated.proposal.mode === 'run-change' &&
        updated.proposal.changes,
    ).toEqual([
      {
        op: 'update',
        memberId: 'dev',
        name: 'Dev',
        fields: [
          {
            field: 'role',
            before: 'Writes the code',
            after: 'Reviews the code',
          },
        ],
        task: null,
      },
    ]);
  });

  it("refuses to remove the chat's own agent, the lead", async () => {
    const t = build();
    teamRun(t);

    const result = await t.service.prepareChange('run-1', {
      summary: 's',
      reason: 'r',
      edits: [{ op: 'remove', memberId: 'agent' }],
    });

    expect(result).toMatchObject({ ok: false, code: 'LEAD_STAYS' });
  });

  it('refuses an edit to an agent the team does not have', async () => {
    const t = build();
    teamRun(t);

    const result = await t.service.prepareChange('run-1', {
      summary: 's',
      reason: 'r',
      edits: [{ op: 'remove', memberId: 'ghost' }],
    });

    expect(result).toMatchObject({ ok: false, code: 'UNKNOWN_MEMBER' });
  });

  it('refuses an edit to an agent the same change already removed', async () => {
    const t = build();
    teamRun(t);

    const result = await t.service.prepareChange('run-1', {
      summary: 's',
      reason: 'r',
      edits: [
        { op: 'remove', memberId: 'dev' },
        { op: 'update', memberId: 'dev', role: 'Reviews' },
      ],
    });

    expect(result).toMatchObject({ ok: false, code: 'UNKNOWN_MEMBER' });
  });

  it('refuses to re-add an id that has departed from the run', async () => {
    const t = build();
    teamRun(
      t,
      JSON.stringify([{ memberId: 'qa', leftAt: '2026-11-25T10:00:00.000Z' }]),
    );

    const result = await t.service.prepareChange('run-1', {
      summary: 's',
      reason: 'r',
      edits: [
        {
          op: 'add',
          member: {
            id: 'qa',
            name: 'QA',
            role: 'Tests',
            task: 't',
            instructions: 'i',
            agent: 'claude',
          },
        },
      ],
    });

    expect(result).toMatchObject({ ok: false, code: 'MEMBER_EXISTS' });
  });

  it('refuses a change that would take a chat team over twelve agents', async () => {
    const t = build();
    const twelve = Array.from({ length: 12 }, (_, at) =>
      member(`m${at}`, { name: `M${at}`, agent: 'claude' }),
    );
    const run = teamRunOf('run-1', teamOf([lead, ...twelve]));
    t.runs.set('run-1', run);
    t.setTeam(teamOf([lead, ...twelve]));

    const result = await t.service.prepareChange('run-1', {
      summary: 's',
      reason: 'r',
      edits: [
        {
          op: 'add',
          member: {
            id: 'extra',
            name: 'Extra',
            role: 'x',
            task: 't',
            instructions: 'i',
            agent: 'claude',
          },
        },
      ],
    });

    expect(result).toMatchObject({ ok: false, code: 'TOO_MANY_MEMBERS' });
  });
});

describe('ChatTeamService.carryOutVerdict', () => {
  it('records a declined start and starts nothing', async () => {
    const t = build();

    await t.service.carryOutVerdict(
      'run-1',
      'req-1',
      startProposal(),
      false,
      undefined,
      t.cards,
    );

    expect(t.cards.deliverOwnedCardVerdict).toHaveBeenCalledWith(
      'run-1',
      'req-1',
      false,
      '(Declined — no team was started.)',
      undefined,
    );
    expect(t.executor.promoteChat).not.toHaveBeenCalled();
  });

  it('holds an allowed start until the chat’s turn ends', async () => {
    const t = build();

    await t.service.carryOutVerdict(
      'run-1',
      'req-1',
      startProposal(),
      true,
      undefined,
      t.cards,
    );

    expect(t.chats.whenTurnEnds).toHaveBeenCalledWith(
      'run-1',
      expect.any(Function),
    );
    expect(t.chats.promotionBlockers).not.toHaveBeenCalled();
    expect(t.executor.promoteChat).not.toHaveBeenCalled();
  });

  it('records a start the press found blocked, with its causes, and promotes nothing', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());
    t.setBlockers(['a turn of this chat is still running']);

    await t.service.carryOutVerdict(
      'run-1',
      'req-1',
      startProposal(),
      true,
      undefined,
      t.cards,
    );
    await t.held[0]!();

    expect(t.chats.promotionBlockers).toHaveBeenCalledWith(
      'run-1',
      'req-1',
      true,
    );
    expect(t.cards.deliverOwnedCardVerdict).toHaveBeenCalledWith(
      'run-1',
      'req-1',
      true,
      '(Not started — a turn of this chat is still running. Close what is named, then propose the team again with run_team.)',
      undefined,
      { kind: 'not-started', causes: ['a turn of this chat is still running'] },
    );
    expect(t.executor.promoteChat).not.toHaveBeenCalled();
    expect(t.chats.releaseForTeam).not.toHaveBeenCalled();
  });

  it('starts the team once no turn runs: records it, releases the chat, then promotes it with the plan, the tasks and the note', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());

    await t.service.carryOutVerdict(
      'run-1',
      'req-1',
      startProposal(),
      true,
      'Keep it short',
      t.cards,
    );
    await t.held[0]!();

    expect(t.chats.recordOwnedCardVerdict).toHaveBeenCalledWith(
      'run-1',
      'req-1',
      true,
      {
        answer: 'Keep it short',
        outcome: { kind: 'started' },
      },
    );
    expect(t.chats.releaseForTeam).toHaveBeenCalledWith('run-1');
    expect(t.executor.promoteChat).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({ members: expect.any(Array) }),
    );
    const open = t.executor.openChatTeamPass as ReturnType<typeof vi.fn>;
    expect(open).toHaveBeenCalledWith(
      'run-1',
      expect.stringContaining('1. Read the spec'),
      'This chat is now a team: Dev joined it.',
    );
    const prompt = open.mock.calls[0]![1] as string;
    expect(prompt).toContain('2. Build it');
    expect(prompt).toContain(
      'Dev (id dev, claude): Writes the code Task: Build it',
    );
    expect(prompt).toContain("The user's note: Keep it short");
    expect(
      (t.chats.releaseForTeam as ReturnType<typeof vi.fn>).mock
        .invocationCallOrder[0]!,
    ).toBeLessThan(open.mock.invocationCallOrder[0]!);
  });

  it('reports a start the executor could not promote as not started, and carries nothing on', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());
    t.executor.promoteChat!.mockResolvedValueOnce(false);

    await t.service.carryOutVerdict(
      'run-1',
      'req-1',
      startProposal(),
      true,
      undefined,
      t.cards,
    );
    await t.held[0]!();

    expect(t.cards.deliverOwnedCardVerdict).toHaveBeenCalledWith(
      'run-1',
      'req-1',
      true,
      '(Not started — the chat could not become a team. Propose the team again with run_team.)',
      undefined,
      { kind: 'not-started', causes: ['the chat could not become a team'] },
    );
    expect(t.chats.recordOwnedCardVerdict).not.toHaveBeenCalled();
    expect(t.chats.releaseForTeam).not.toHaveBeenCalled();
    expect(t.executor.openChatTeamPass).not.toHaveBeenCalled();
  });

  it('reports a start whose promotion throws the same way as not started', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());
    t.executor.promoteChat!.mockRejectedValueOnce(
      new Error('database is locked'),
    );

    await t.service.carryOutVerdict(
      'run-1',
      'req-1',
      startProposal(),
      true,
      undefined,
      t.cards,
    );
    await t.held[0]!();

    expect(t.cards.deliverOwnedCardVerdict).toHaveBeenCalledWith(
      'run-1',
      'req-1',
      true,
      '(Not started — the chat could not become a team. Propose the team again with run_team.)',
      undefined,
      { kind: 'not-started', causes: ['the chat could not become a team'] },
    );
    expect(t.chats.recordOwnedCardVerdict).not.toHaveBeenCalled();
    expect(t.chats.releaseForTeam).not.toHaveBeenCalled();
    expect(t.executor.openChatTeamPass).not.toHaveBeenCalled();
  });

  it('applies an allowed change: the removed ids go to the executor, and the card records it changed', async () => {
    const t = build();
    t.runs.set(
      'run-1',
      teamRunOf(
        'run-1',
        teamOf([lead, member('dev', { name: 'Dev', agent: 'claude' })]),
      ),
    );
    const next = teamOf([lead]);
    const proposal = changeProposal(
      [{ op: 'remove', memberId: 'dev', name: 'Dev' }],
      next,
    );

    await t.service.carryOutVerdict(
      'run-1',
      'req-1',
      proposal,
      true,
      undefined,
      t.cards,
    );

    expect(t.executor.changeRunTeam).toHaveBeenCalledWith(
      'run-1',
      next,
      'base-hash',
      ['dev'],
    );
    expect(t.cards.deliverOwnedCardVerdict).toHaveBeenCalledWith(
      'run-1',
      'req-1',
      true,
      expect.stringContaining('(Applied — The team now: '),
      undefined,
      { kind: 'changed' },
    );
  });

  it('records a change the executor refuses as not changed, with its reason', async () => {
    const t = build();
    t.runs.set('run-1', teamRunOf('run-1', teamOf([lead])));
    (
      t.executor.changeRunTeam as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      status: 'refused',
      reason: 'the team changed since the card was raised',
    });
    const proposal = changeProposal(
      [{ op: 'remove', memberId: 'dev', name: 'Dev' }],
      teamOf([lead]),
    );

    await t.service.carryOutVerdict(
      'run-1',
      'req-1',
      proposal,
      true,
      undefined,
      t.cards,
    );

    expect(t.cards.deliverOwnedCardVerdict).toHaveBeenCalledWith(
      'run-1',
      'req-1',
      true,
      '(Not applied — the team changed since the card was raised. Propose the change again with run_team.)',
      undefined,
      {
        kind: 'not-changed',
        reason: 'the team changed since the card was raised',
      },
    );
  });
});

describe('ChatTeamService.applyRemarkChange', () => {
  const addRequest: RunTeamChangeRequest = {
    summary: 'Add a reviewer',
    reason: 'More checks',
    edits: [
      {
        op: 'add',
        member: {
          id: 'rev',
          name: 'Rev',
          role: 'Reviews',
          task: 'Review it',
          instructions: 'Be strict',
          agent: 'claude',
        },
      },
    ],
  };

  /** Starts a team with a note, so the lead's first turn holds the one-change grant. */
  async function startedWithNote(t: ReturnType<typeof build>): Promise<void> {
    t.runs.set('run-1', chatRun());
    await t.service.carryOutVerdict(
      'run-1',
      'req-1',
      startProposal(),
      true,
      'Add a reviewer',
      t.cards,
    );
    await t.held[0]!();
  }

  it('answers null when no start with a note granted the change', async () => {
    const t = build();
    t.runs.set(
      'run-1',
      teamRunOf('run-1', teamOf([lead, member('dev', { agent: 'claude' })])),
    );

    expect(await t.service.applyRemarkChange('run-1', addRequest)).toBeNull();
    expect(t.executor.changeRunTeam).not.toHaveBeenCalled();
  });

  it('applies one add at once: writes its row, changes the run, and says so', async () => {
    const t = build();
    await startedWithNote(t);

    const answer = await t.service.applyRemarkChange('run-1', addRequest);

    expect(answer).toEqual({
      text: expect.stringContaining(
        "Applied per the user's note, with no card: + Rev joins.",
      ),
      refused: false,
      rest: [],
    });
    expect(t.executor.writeRunNote).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({
        severity: 'info',
        chatTeam: {
          phase: 'changed',
          remark: true,
          changes: [expect.objectContaining({ op: 'add' })],
        },
      }),
    );
    expect(t.executor.changeRunTeam).toHaveBeenCalledWith(
      'run-1',
      expect.anything(),
      expect.any(String),
      [],
    );
  });

  it('spends the grant: a second change in the same turn goes on a card', async () => {
    const t = build();
    await startedWithNote(t);
    await t.service.applyRemarkChange('run-1', addRequest);

    expect(await t.service.applyRemarkChange('run-1', addRequest)).toBeNull();
  });

  it('leaves a call that only removes to its card, and keeps the grant for the add that follows', async () => {
    const t = build();
    await startedWithNote(t);

    expect(
      await t.service.applyRemarkChange('run-1', {
        summary: 's',
        reason: 'r',
        edits: [{ op: 'remove', memberId: 'dev' }],
      }),
    ).toBeNull();
    expect(t.executor.changeRunTeam).not.toHaveBeenCalled();
    expect(
      (await t.service.applyRemarkChange('run-1', addRequest))?.refused,
    ).toBe(false);
  });

  it('applies exactly one of two changes at once and hands the other back for a card', async () => {
    const t = build();
    await startedWithNote(t);
    const update = { op: 'update' as const, memberId: 'dev', role: 'Checks' };

    const answer = await t.service.applyRemarkChange('run-1', {
      summary: 's',
      reason: 'r',
      edits: [{ op: 'remove', memberId: 'dev' }, addRequest.edits[0]!, update],
    });

    expect(answer).toMatchObject({
      refused: false,
      rest: [{ op: 'remove', memberId: 'dev' }, update],
    });
    expect(t.executor.changeRunTeam).toHaveBeenCalledTimes(1);
  });

  it('still applies after other tool calls of the lead’s turn, a refused run_team among them', async () => {
    const t = build();
    await startedWithNote(t);
    t.rows.push(
      {
        seq: 8,
        kind: 'tool_call',
        memberId: 'agent',
        inCall: null,
        toolNameLower: RUN_TEAM,
      },
      {
        seq: 9,
        kind: 'tool_call',
        memberId: 'agent',
        inCall: null,
        toolNameLower: 'toolsearch',
      },
    );

    expect(
      (await t.service.applyRemarkChange('run-1', addRequest))?.text,
    ).toContain("Applied per the user's note");
  });

  it('answers null once the lead’s turn has completed', async () => {
    const t = build();
    await startedWithNote(t);
    t.rows.push({
      seq: 8,
      kind: 'turn_complete',
      memberId: 'agent',
      inCall: null,
      toolNameLower: null,
    });

    expect(await t.service.applyRemarkChange('run-1', addRequest)).toBeNull();
  });

  it('leaves a refused change unwritten, says it was not applied, and keeps the grant', async () => {
    const t = build();
    await startedWithNote(t);
    t.executor.changeRunTeam!.mockResolvedValueOnce({
      status: 'refused',
      reason: 'the team is being changed by another request',
    });

    const answer = await t.service.applyRemarkChange('run-1', addRequest);

    expect(answer).toEqual({
      text: 'Not applied — the team is being changed by another request. No card was shown.',
      refused: true,
      rest: [],
    });
    expect(t.executor.writeRunNote).not.toHaveBeenCalled();
    expect(
      (await t.service.applyRemarkChange('run-1', addRequest))?.refused,
    ).toBe(false);
  });

  it('writes the remark’s row only after the change lands', async () => {
    const t = build();
    await startedWithNote(t);

    await t.service.applyRemarkChange('run-1', addRequest);

    const changed = t.executor.changeRunTeam!.mock.invocationCallOrder[0]!;
    const noted = t.executor.writeRunNote!.mock.invocationCallOrder[0]!;
    expect(noted).toBeGreaterThan(changed);
    expect(t.executor.writeRunNote).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({
        chatTeam: expect.objectContaining({ phase: 'changed', remark: true }),
      }),
    );
  });

  it('grants no change when the lead’s team pass did not open, though a note was typed', async () => {
    const t = build();
    t.executor.openChatTeamPass!.mockResolvedValueOnce(null);
    await startedWithNote(t);

    expect(await t.service.applyRemarkChange('run-1', addRequest)).toBeNull();
    expect(t.executor.changeRunTeam).not.toHaveBeenCalled();
  });
});

describe('ChatTeamService — the CLI profile of an agent', () => {
  const onProfile = { id: 'reviewer', configDir: MANIFEST.configDir };
  const change = (
    ...edits: RunTeamChangeRequest['edits']
  ): RunTeamChangeRequest => ({ summary: 's', reason: 'r', edits });
  const teamWithCodex = (): Team =>
    teamOf([lead, member('reviewer', { name: 'Reviewer', agent: 'codex' })]);

  it('starts a member on the profile it names, and the card names that profile', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());

    const result = await t.service.prepareStart('run-1', {
      ...startRequest,
      team: { name: 'Builders', members: [dev, reviewer] },
    });

    if (!result.ok || result.proposal.mode !== 'run-start') {
      throw new Error('no start card');
    }
    expect(
      result.proposal.members.map(({ member: shown }) => shown.profile),
    ).toEqual([null, 'Manifest']);
    await t.service.carryOutVerdict(
      'run-1',
      'card-1',
      result.proposal,
      true,
      undefined,
      t.cards,
    );
    await t.held[0]!();
    const started = t.executor.promoteChat!.mock.calls[0]![1] as Team;
    expect(started.members.at(-1)).toMatchObject(onProfile);
    expect(started.members[1]).not.toHaveProperty('configDir');
  });

  it("names the chat's own profile on a member that takes it over", async () => {
    const t = build();
    t.runs.set(
      'run-1',
      chatRun({ agentKind: 'codex', configDir: MANIFEST.configDir }),
    );
    const { configDir: _unnamed, ...plain } = reviewer;

    const result = await t.service.prepareStart('run-1', {
      ...startRequest,
      team: { name: 'Builders', members: [plain] },
    });

    expect(result).toMatchObject({
      ok: true,
      proposal: {
        lead: { profile: 'Manifest' },
        members: [{ member: { profile: 'Manifest' } }],
      },
    });
  });

  it('refuses a profile Geniro does not know, in a start, an add and an update, with no card', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());
    const unknown = { ...reviewer, configDir: '/etc' };

    expect(
      await t.service.prepareStart('run-1', {
        ...startRequest,
        team: { name: 'Builders', members: [unknown] },
      }),
    ).toEqual({
      ok: false,
      code: 'CONFIG_DIR_UNKNOWN',
      message: 'Reviewer: no profile /etc',
    });

    t.setTeam(teamWithCodex());
    t.runs.set('run-1', teamRunOf('run-1', teamWithCodex()));
    for (const edit of [
      { op: 'add' as const, member: { ...unknown, id: 'second' } },
      { op: 'update' as const, memberId: 'reviewer', configDir: '/etc' },
    ]) {
      expect(
        await t.service.prepareChange('run-1', change(edit)),
      ).toMatchObject({ ok: false, code: 'CONFIG_DIR_UNKNOWN' });
    }
  });

  it('turns a model away from the profile it would run on, in a start, an add and an update, with no card', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());
    t.unfit.add(`${MANIFEST.configDir}\n${reviewer.model}`);

    expect(
      await t.service.prepareStart('run-1', {
        ...startRequest,
        team: { name: 'Builders', members: [reviewer] },
      }),
    ).toEqual({
      ok: false,
      code: 'model_unavailable_for_profile',
      message: `Reviewer: the model "${reviewer.model}" is not offered by this profile`,
    });

    t.setTeam(teamWithCodex());
    t.runs.set('run-1', teamRunOf('run-1', teamWithCodex()));
    for (const edit of [
      { op: 'add' as const, member: { ...reviewer, id: 'second' } },
      {
        op: 'update' as const,
        memberId: 'reviewer',
        model: reviewer.model,
        configDir: MANIFEST.configDir,
      },
    ]) {
      expect(
        await t.service.prepareChange('run-1', change(edit)),
      ).toMatchObject({ ok: false, code: 'model_unavailable_for_profile' });
    }
  });

  it('puts the same model on the other profile when the agent names it, and starts the team with each agent on the profile it chose', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());
    t.unfit.add(`${MANIFEST.configDir}\n${reviewer.model}`);
    const onWork = {
      ...reviewer,
      id: 'second',
      name: 'Second',
      configDir: WORK.configDir,
    };

    const result = await t.service.prepareStart('run-1', {
      ...startRequest,
      team: { name: 'Builders', members: [onWork] },
    });

    if (!result.ok || result.proposal.mode !== 'run-start') {
      throw new Error('no start card');
    }
    expect(t.profiles.modelFit).toHaveBeenCalledWith(
      'codex',
      reviewer.model,
      WORK.configDir,
      true,
    );
    expect(result.proposal.members[0]!.member).toMatchObject({
      model: reviewer.model,
      profile: 'Work',
    });
    await t.service.carryOutVerdict(
      'run-1',
      'card-1',
      result.proposal,
      true,
      undefined,
      t.cards,
    );
    await t.held[0]!();
    const started = t.executor.promoteChat!.mock.calls[0]![1] as Team;
    expect(started.members.at(-1)).toMatchObject({
      id: 'second',
      model: reviewer.model,
      configDir: WORK.configDir,
    });
  });

  it("asks about the chat's own profile for an agent that takes it over, and about the default one otherwise", async () => {
    const t = build();
    t.runs.set(
      'run-1',
      chatRun({ agentKind: 'codex', configDir: MANIFEST.configDir }),
    );
    const { configDir: _unnamed, ...plain } = reviewer;

    await t.service.prepareStart('run-1', {
      ...startRequest,
      team: { name: 'Builders', members: [plain] },
    });
    t.runs.set('run-1', chatRun());
    await t.service.prepareStart('run-1', {
      ...startRequest,
      team: { name: 'Builders', members: [plain] },
    });

    expect(t.profiles.modelFit.mock.calls).toEqual([
      ['codex', reviewer.model, MANIFEST.configDir, false],
      ['codex', reviewer.model, null, true],
    ]);
  });

  it('puts an added agent and one that has not worked yet on the profile, each named on the card', async () => {
    const t = build();
    t.setTeam(teamWithCodex());
    t.runs.set('run-1', teamRunOf('run-1', teamWithCodex()));

    const result = await t.service.prepareChange(
      'run-1',
      change(
        { op: 'add', member: { ...reviewer, id: 'second' } },
        {
          op: 'update',
          memberId: 'reviewer',
          configDir: MANIFEST.configDir,
        },
      ),
    );

    expect(result).toMatchObject({
      ok: true,
      proposal: {
        changes: [
          { op: 'add', member: { memberId: 'second', profile: 'Manifest' } },
          {
            op: 'update',
            memberId: 'reviewer',
            fields: [{ field: 'profile', before: null, after: 'Manifest' }],
          },
        ],
      },
    });
    if (!result.ok) {
      throw new Error('no change card');
    }
    expect(
      result.proposal.team.members
        .filter(({ id }) => id !== 'agent')
        .map(({ configDir }) => configDir),
    ).toEqual([MANIFEST.configDir, MANIFEST.configDir]);
  });

  it('keeps an agent that has worked on its profile, on the card and at the press', async () => {
    const t = build();
    t.setTeam(teamWithCodex());
    t.runs.set('run-1', teamRunOf('run-1', teamWithCodex()));
    const move = change({
      op: 'update',
      memberId: 'reviewer',
      configDir: MANIFEST.configDir,
    });
    const prepared = await t.service.prepareChange('run-1', move);
    if (!prepared.ok) {
      throw new Error('no change card');
    }

    t.worked.add('reviewer');

    expect(await t.service.prepareChange('run-1', move)).toMatchObject({
      ok: false,
      code: 'PROFILE_IN_USE',
    });
    await t.service.carryOutVerdict(
      'run-1',
      'card-1',
      prepared.proposal as RunTeamProposal,
      true,
      undefined,
      t.cards,
    );
    expect(t.executor.changeRunTeam).not.toHaveBeenCalled();
    expect(t.cards.deliverOwnedCardVerdict).toHaveBeenCalledWith(
      'run-1',
      'card-1',
      true,
      expect.stringContaining('Not applied'),
      undefined,
      {
        kind: 'not-changed',
        reason: expect.stringContaining('has already worked') as string,
      },
    );
  });

  it('never applies a change naming a profile without its card, even right after a start with a note', async () => {
    const t = build();
    t.runs.set('run-1', chatRun());
    await t.service.carryOutVerdict(
      'run-1',
      'card-1',
      startProposal(),
      true,
      'add a reviewer on Manifest',
      t.cards,
    );
    await t.held[0]!();

    expect(
      await t.service.applyRemarkChange(
        'run-1',
        change({ op: 'add', member: reviewer }),
      ),
    ).toBeNull();
    expect(t.executor.changeRunTeam).not.toHaveBeenCalled();
  });
});
