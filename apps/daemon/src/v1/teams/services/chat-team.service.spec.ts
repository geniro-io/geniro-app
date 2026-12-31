import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import type { OwnedCardHost } from '../../agents/chat.types';
import type { ItemDao } from '../../agents/dao/item.dao';
import type { RunDao } from '../../agents/dao/run.dao';
import type { Run } from '../../runs/entity/run.entity';
import { member, teamOf } from '../__tests__/team-builders';
import type {
  RunTeamChange,
  RunTeamChangeRequest,
  RunTeamProposal,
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
  title: 'Build it',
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
    modelParameters: null,
    contextWindow: null,
    autoCompactPercent: null,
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
    asked: true,
    words: null,
    leavesPlan: false,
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
        title: 'Build it',
        agentId: null,
        otherAccount: false,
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
  const rows: Row[] = [];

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
  const executor = {
    assertRunnable: vi.fn(async () => undefined),
    ownRunner: vi.fn(async (_runId: string, leader: unknown) => leader),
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
  } as unknown as CliProfilesService;

  const service = new ChatTeamService(
    em,
    runDao,
    itemDao,
    executor,
    runTeams,
    health,
    profiles,
  );
  return {
    service,
    runs,
    rows,
    executor: executor as unknown as Record<string, ReturnType<typeof vi.fn>>,
    cards,
    setTeam: (next: Team) => {
      team = next;
    },
    setMissing: (next: string[]) => {
      missing = next;
    },
  };
}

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
            title: 'Review it',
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
        profile: null,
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
            title: 't',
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
            title: 't',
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
  it('hands a start card’s press to who starts agents, with the note typed', async () => {
    const t = build();
    const answered = vi.fn(async () => undefined);
    t.service.useStartAnswers(answered);

    await t.service.carryOutVerdict(
      'run-1',
      'req-1',
      startProposal(),
      true,
      ' Keep it short ',
      t.cards,
    );

    expect(answered).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'run-1',
        requestId: 'req-1',
        allow: true,
        note: 'Keep it short',
      }),
    );
    expect(t.executor.changeRunTeam).not.toHaveBeenCalled();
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
          title: 'Review it',
          instructions: 'Be strict',
          agent: 'claude',
        },
      },
    ],
  };

  function startedWithNote(t: ReturnType<typeof build>): void {
    t.runs.set(
      'run-1',
      teamRunOf('run-1', teamOf([lead, member('dev', { agent: 'claude' })])),
    );
    t.service.grantRemark('run-1', 7);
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
    startedWithNote(t);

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
    startedWithNote(t);
    await t.service.applyRemarkChange('run-1', addRequest);

    expect(await t.service.applyRemarkChange('run-1', addRequest)).toBeNull();
  });

  it('leaves a call that only removes to its card, and keeps the grant for the add that follows', async () => {
    const t = build();
    startedWithNote(t);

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
    startedWithNote(t);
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
    startedWithNote(t);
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
    startedWithNote(t);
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
    startedWithNote(t);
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
    startedWithNote(t);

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
});

describe('ChatTeamService — the CLI profile of an agent', () => {
  const change = (
    ...edits: RunTeamChangeRequest['edits']
  ): RunTeamChangeRequest => ({ summary: 's', reason: 'r', edits });
  const teamWithCodex = (): Team =>
    teamOf([lead, member('reviewer', { name: 'Reviewer', agent: 'codex' })]);

  it('refuses a profile Geniro does not know, in an add and an update, with no card', async () => {
    const t = build();
    const unknown = { ...reviewer, configDir: '/etc' };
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

  it('names the profile an updated agent runs on, also when only its model changes', async () => {
    const t = build();
    const team = teamOf([
      lead,
      member('reviewer', {
        name: 'Reviewer',
        agent: 'codex',
        configDir: MANIFEST.configDir,
      }),
      member('plain', { name: 'Plain', agent: 'codex' }),
    ]);
    t.setTeam(team);
    t.runs.set('run-1', teamRunOf('run-1', team));

    const result = await t.service.prepareChange(
      'run-1',
      change(
        { op: 'update', memberId: 'reviewer', model: 'gpt-5.5' },
        { op: 'update', memberId: 'plain', model: 'gpt-5.5' },
      ),
    );

    if (!result.ok || result.proposal.mode !== 'run-change') {
      throw new Error('no change card');
    }
    expect(
      result.proposal.changes.map((entry) =>
        entry.op === 'update' ? [entry.memberId, entry.profile] : null,
      ),
    ).toEqual([
      ['reviewer', 'Manifest'],
      ['plain', null],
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

  it('moves an agent that has worked to another profile, on the card and at the press', async () => {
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
    expect(prepared.proposal).toMatchObject({
      changes: [
        {
          op: 'update',
          memberId: 'reviewer',
          fields: [{ field: 'profile', before: null, after: 'Manifest' }],
        },
      ],
    });
    await t.service.carryOutVerdict(
      'run-1',
      'card-1',
      prepared.proposal as RunTeamProposal,
      true,
      undefined,
      t.cards,
    );
    expect(t.executor.changeRunTeam).toHaveBeenCalledTimes(1);
  });

  it('lets the lead move itself, named self, to another CLI with that CLI’s defaults', async () => {
    const t = build();
    t.setTeam(teamWithCodex());
    t.runs.set('run-1', teamRunOf('run-1', teamWithCodex()));

    const prepared = await t.service.prepareChange(
      'run-1',
      change({
        op: 'update',
        memberId: 'self',
        agent: 'codex',
        model: 'gpt-5.5',
      }),
    );

    if (!prepared.ok) {
      throw new Error(prepared.message);
    }
    const lead = prepared.proposal.team.members.find(
      ({ id }) => id === 'agent',
    );
    expect(lead).toMatchObject({ agent: 'codex', model: 'gpt-5.5' });
    expect(lead?.effort).toBeUndefined();
    expect(prepared.proposal).toMatchObject({
      changes: [
        {
          op: 'update',
          memberId: 'agent',
          fields: [
            { field: 'agent', before: 'claude', after: 'codex' },
            { field: 'model', before: null, after: 'gpt-5.5' },
          ],
        },
      ],
    });
  });
  it('never applies a change naming a profile without its card, even right after a start with a note', async () => {
    const t = build();
    t.runs.set('run-1', teamRunOf('run-1', teamWithCodex()));
    t.service.grantRemark('run-1', 7);

    expect(
      await t.service.applyRemarkChange(
        'run-1',
        change({ op: 'add', member: reviewer }),
      ),
    ).toBeNull();
    expect(t.executor.changeRunTeam).not.toHaveBeenCalled();
  });
});
