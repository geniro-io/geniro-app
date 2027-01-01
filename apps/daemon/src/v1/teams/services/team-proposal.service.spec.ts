import { readFileSync } from 'node:fs';
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import { profileOwning } from '../../agents/__tests__/fake-profile-identity';
import {
  type DeferredCard,
  type DeferredCardResponder,
  HOST_PROPOSE_TEAM_TOOL,
  HOST_RUN_TEAM_TOOL,
  type RowOrigin,
  type TeamProposalOutcome,
} from '../../agents/chat.types';
import type { ItemDao } from '../../agents/dao/item.dao';
import type { RunDao } from '../../agents/dao/run.dao';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { ChatService } from '../../agents/services/chat.service';
import type { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { ProjectInstructionChangeDao } from '../../projects/dao/project-instruction-change.dao';
import type { ProjectInstructionBlock } from '../../projects/projects.types';
import type { ProjectsService } from '../../projects/services/projects.service';
import { keepInProject, keptChanges } from '../__tests__/based-teams';
import { knownCliProfiles } from '../__tests__/known-cli-profiles';
import { member, teamOf } from '../__tests__/team-builders';
import type { TeamChangeLogDao } from '../dao/team-change-log.dao';
import type {
  RunTeamProposal,
  Team,
  TeamChangeLogRecord,
  TeamProposal,
} from '../teams.types';
import {
  configDirToken,
  redactConfigDirs,
} from '../utils/config-dir-redaction';
import { TEAM_BACKUP_DIR } from '../utils/team-backup';
import type { TeamEdit } from '../utils/team-edits';
import { teamVersionOf } from '../utils/team-version';
import { AvatarStoreService } from './avatar-store.service';
import type { ChatTeamService } from './chat-team.service';
import { RuleMoveCheckService } from './rule-move-check.service';
import type { TeamCardsService } from './team-cards.service';
import { TeamChangeLogService } from './team-change-log.service';
import type { TeamExecutorService } from './team-executor.service';
import { TeamOverlayService } from './team-overlay.service';
import { TeamProposalService } from './team-proposal.service';
import { TeamStoreService } from './team-store.service';

const TEAM: Team = teamOf(
  [member('coder', { approval: 'ask' }), member('reviewer')],
  { name: 'Review Team' },
);

const FASTER: Team = {
  ...TEAM,
  members: TEAM.members.map((m) =>
    m.id === 'reviewer' ? { ...m, model: 'sonnet' } : m,
  ),
};

/** `team` with the member `id` changed by `overrides`. */
const withMember = (
  team: Team,
  id: string,
  overrides: Partial<Team['members'][number]>,
): Team => ({
  ...team,
  members: team.members.map((m) => (m.id === id ? { ...m, ...overrides } : m)),
});

/** `Run.pendingTeamProposal` per run, and every write to it in order. */
class FakeRuns {
  readonly column = new Map<string, string | null>();
  /** The team each builder chat edits, by run. */
  readonly edits = new Map<string, string>();
  /** The runs that are team runs. */
  readonly teamRuns = new Set<string>();
  /** The folder each chat works in, by run. */
  readonly folders = new Map<string, string>();
  readonly writes: { runId: string; value: string | null }[] = [];
  /** Set by a test to watch what was on disk at the moment of a write. */
  onWrite: ((value: string | null) => void) | null = null;
  /** Set by a test to make a write of this kind fail. */
  failWrite: ((value: string | null) => boolean) | null = null;
  /** Set by a test to hold a clear back until it is released. */
  holdClear: Promise<void> | null = null;

  getById(id: string): Promise<{
    pendingTeamProposal: string | null;
    editsTeamSlug: string | null;
    teamId: string | null;
    cwd: string | null;
  }> {
    return Promise.resolve({
      pendingTeamProposal: this.column.get(id) ?? null,
      editsTeamSlug: this.edits.get(id) ?? null,
      teamId: this.teamRuns.has(id) ? 'team' : null,
      cwd: this.folders.get(id) ?? null,
    });
  }
  setPendingTeamProposal(id: string, value: string | null): Promise<void> {
    if (this.failWrite?.(value)) {
      return Promise.reject(new Error('SQLITE_BUSY: /private/geniro.db'));
    }
    const write = (): void => {
      this.onWrite?.(value);
      this.writes.push({ runId: id, value });
      this.column.set(id, value);
    };
    if (value === null && this.holdClear !== null) {
      return this.holdClear.then(write);
    }
    write();
    return Promise.resolve();
  }
  listRunsWithPendingTeamProposal(): Promise<
    { id: string; pendingTeamProposal: string | null }[]
  > {
    return Promise.resolve(
      [...this.column]
        .filter(([, value]) => value !== null)
        .map(([id, value]) => ({ id, pendingTeamProposal: value })),
    );
  }
}

/**
 * `ChatService`'s deferred-card half over a REAL registry, so a press goes
 * through the registry's own resolve — what decides that a second press finds
 * nothing. The rows it would write are recorded as calls.
 */
interface FakeProject {
  id: string;
  name: string;
  teamSlug: string | null;
  instructionsRevision: number;
  instructionBlocks: ProjectInstructionBlock[];
}

/** The projects service's reads and its revision-guarded write, over `rows`. */
function fakeProjects(rows: Map<string, FakeProject>): ProjectsService {
  const read = (id: string): FakeProject => {
    const row = rows.get(id);
    if (row === undefined) {
      throw new NotFoundException('PROJECT_NOT_FOUND', `no project ${id}`);
    }
    return row;
  };
  return {
    list: () => Promise.resolve([...rows.values()].map((row) => ({ ...row }))),
    get: (id: string) => Promise.resolve({ ...read(id) }),
    update: (
      id: string,
      patch: {
        instructionBlocks: ProjectInstructionBlock[];
        expectedInstructionsRevision: number;
      },
    ) => {
      const row = read(id);
      if (row.instructionsRevision !== patch.expectedInstructionsRevision) {
        return Promise.reject(
          new ConflictException('PROJECT_INSTRUCTIONS_DRIFT', 'moved'),
        );
      }
      row.instructionBlocks = patch.instructionBlocks;
      row.instructionsRevision += 1;
      return Promise.resolve({ ...row });
    },
  } as unknown as ProjectsService;
}

function fakeChats(approvals: ApprovalRegistry) {
  const track = (
    runId: string,
    requestId: string,
    card: DeferredCard,
    respond: DeferredCardResponder,
  ): void =>
    approvals.track({
      runId,
      memberId: 'agent',
      requestId,
      toolName: card.toolName,
      input: card.input,
      question: false,
      origin: 'geniro',
      deferred: true,
      respond: (allow, answer) => {
        respond(allow, answer);
        return true;
      },
    });
  return {
    raiseOwnedCard: vi.fn(
      (
        runId: string,
        requestId: string,
        card: DeferredCard,
        respond: DeferredCardResponder,
        _origin?: RowOrigin,
      ) => {
        track(runId, requestId, card, respond);
        return Promise.resolve();
      },
    ),
    trackOwnedCard: vi.fn(track),
    retireOwnedCard: vi.fn((runId: string, requestId: string) => {
      approvals.abandon(runId, requestId);
      return Promise.resolve();
    }),
    isArchived: vi.fn((_runId: string) => Promise.resolve(false)),
    deliverOwnedCardVerdict: vi.fn(
      (
        _runId: string,
        _requestId: string,
        _allow: boolean,
        _message: string,
        _answer?: string,
        _outcome?: TeamProposalOutcome,
      ) => Promise.resolve(),
    ),
  };
}

describe('TeamProposalService', () => {
  let dir: string;
  /** Two profiles the user named in Settings: claude's and codex's. */
  let workDir: string;
  let codexDir: string;
  let store: TeamStoreService;
  let assertRunnable: Mock;
  let runs: FakeRuns;
  let approvals: ApprovalRegistry;
  let chats: ReturnType<typeof fakeChats>;
  /** The card ids the transcript already closes, per run. */
  let closedCards: Map<string, string[]>;
  /** When each card's row was written, by the card's id. */
  let raisedAt: Map<string, Date>;
  let cardRows: Map<string, Map<number, { kind: string; payload: string }>>;
  let applyRows: Map<string, string[]>;
  let markRows: Map<string, string[]>;
  let logged: TeamChangeLogRecord[];
  let service: TeamProposalService;
  let build: (
    teamCards?: ReturnType<typeof fakeChats>,
    chatTeams?: { carryOutVerdict: Mock },
    profiles?: ProfileIdentityService,
  ) => TeamProposalService;
  let projectRows: Map<string, FakeProject>;
  let projectsFake: ProjectsService;
  let avatars: AvatarStoreService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-proposal-'));
    [workDir, codexDir] = (await Promise.all(
      ['work', 'codex'].map((name) =>
        mkdtemp(join(tmpdir(), `profile-${name}-`)),
      ),
    )) as [string, string];
    store = new TeamStoreService({ teamsDir: dir });
    assertRunnable = vi.fn((team: Team) =>
      Promise.resolve({ team, dropped: [] }),
    );
    runs = new FakeRuns();
    approvals = new ApprovalRegistry();
    chats = fakeChats(approvals);
    closedCards = new Map();
    raisedAt = new Map();
    cardRows = new Map();
    applyRows = new Map();
    markRows = new Map();
    logged = [];
    const overlays = new TeamOverlayService(
      store,
      {
        getById: async (id: string) => {
          const row = projectRows.get(id);
          return row === undefined ? null : { ...row };
        },
      } as unknown as ProjectDao,
      { fork: () => ({ flush: async () => undefined }) } as never,
    );
    projectRows = new Map([
      [
        'p1',
        {
          id: 'p1',
          name: 'Geniro',
          teamSlug: 'team',
          instructionsRevision: 2,
          instructionBlocks: [
            { id: 'repo', title: 'Repo', text: 'Use pnpm.' },
            { id: 'local', title: 'Local', text: 'Run pnpm dev.' },
          ],
        },
      ],
      [
        'p2',
        {
          id: 'p2',
          name: 'Manifest',
          teamSlug: 'other-team',
          instructionsRevision: 0,
          instructionBlocks: [],
        },
      ],
    ]);
    projectsFake = fakeProjects(projectRows);
    avatars = new AvatarStoreService({} as RunDao, {
      root: join(dir, 'avatars'),
      teamsDir: dir,
    });
    const changeLog = new TeamChangeLogService(
      {
        append: (record: TeamChangeLogRecord) => {
          logged.push(record);
          return Promise.resolve();
        },
        idsWrittenBy: (chatRunId: string, cardSeq: number) =>
          Promise.resolve(
            logged
              .filter(
                (entry) =>
                  entry.chatRunId === chatRunId && entry.cardSeq === cardSeq,
              )
              .flatMap((entry) => entry.recommendationIds),
          ),
      } as unknown as TeamChangeLogDao,
      {
        idsWrittenBy: () => Promise.resolve([]),
      } as unknown as ProjectInstructionChangeDao,
    );
    build = (teamCards, chatTeams, profiles) =>
      new TeamProposalService(
        store,
        { assertRunnable } as unknown as TeamExecutorService,
        { fork: () => ({}) } as unknown as EntityManager,
        runs as unknown as RunDao,
        {
          rowAtSeq: (runId: string, seq: number) =>
            Promise.resolve(cardRows.get(runId)?.get(seq) ?? null),
          userMessagesInOrder: (runId: string) =>
            Promise.resolve(
              (applyRows.get(runId) ?? []).map((payload) => ({ payload })),
            ),
          recommendationOutcomeRows: (runId: string) =>
            Promise.resolve(
              (markRows.get(runId) ?? []).map((payload) => ({ payload })),
            ),
          rowsByPayloadId: (runId: string, kinds: string[], ids: string[]) =>
            Promise.resolve(
              kinds.includes('approval_request')
                ? ids.flatMap((id) => {
                    const createdAt = raisedAt.get(id);
                    return createdAt === undefined ? [] : [{ id, createdAt }];
                  })
                : (closedCards.get(runId) ?? [])
                    .filter((id) => ids.includes(id))
                    .map((id) => ({ id })),
            ),
        } as unknown as ItemDao,
        chats as unknown as ChatService,
        changeLog,
        overlays,
        projectsFake,
        knownCliProfiles({
          named: [
            { name: 'Work account', configDir: workDir, agentKind: 'claude' },
            { name: 'Reviews', configDir: codexDir, agentKind: 'codex' },
          ],
        }),
        new RuleMoveCheckService(
          { fork: () => ({}) } as unknown as EntityManager,
          changeLog,
          { getById: () => Promise.resolve(null) } as unknown as ProjectDao,
          overlays,
        ),
        teamCards as unknown as TeamCardsService | undefined,
        chatTeams as unknown as ChatTeamService | undefined,
        profiles,
        undefined,
        avatars,
      );
    service = build();
  });

  /** The verdict the agent was handed, once the press has been carried out. */
  async function verdictAfterPress(): Promise<{
    allow: boolean;
    message: string;
    answer: string | undefined;
    outcome: TeamProposalOutcome | undefined;
  }> {
    await vi.waitFor(() =>
      expect(chats.deliverOwnedCardVerdict).toHaveBeenCalled(),
    );
    const [, , allow, message, answer, outcome] =
      chats.deliverOwnedCardVerdict.mock.calls.at(-1)!;
    return { allow, message, answer, outcome };
  }

  function standingCard(runId: string): string {
    const entries = approvals.listByRun(runId);
    expect(entries).toHaveLength(1);
    return entries[0]!.requestId;
  }

  afterEach(async () => {
    for (const folder of [dir, workDir, codexDir]) {
      await rm(folder, { recursive: true, force: true });
    }
  });

  async function proposed(
    request: Parameters<TeamProposalService['prepare']>[0],
  ): Promise<TeamProposal> {
    const prepared = await service.prepare(request);
    if (!prepared.ok) {
      throw new Error(`refused: ${prepared.code} ${prepared.message}`);
    }
    return prepared.proposal;
  }

  it("raises a team run's card through the team host and hands its verdict to the lead, never through the chat", async () => {
    const teamCards = fakeChats(approvals);
    const teamService = build(teamCards);
    runs.teamRuns.add('team-run');

    const outcome = await teamService.propose('team-run', { team: TEAM });
    expect(outcome.status).toBe('shown');
    expect(teamCards.raiseOwnedCard).toHaveBeenCalledWith(
      'team-run',
      expect.any(String),
      expect.objectContaining({ toolName: HOST_PROPOSE_TEAM_TOOL }),
      expect.any(Function),
      undefined,
    );
    expect(chats.raiseOwnedCard).not.toHaveBeenCalled();

    approvals.resolve('team-run', standingCard('team-run'), false);
    await vi.waitFor(() =>
      expect(teamCards.deliverOwnedCardVerdict).toHaveBeenCalled(),
    );
    expect(chats.deliverOwnedCardVerdict).not.toHaveBeenCalled();
  });

  describe('a start card', () => {
    const RAISED = Date.parse('2026-12-31T10:00:00.000Z');

    async function shows(asked: boolean, team = TEAM): Promise<string> {
      const proposal: RunTeamProposal = {
        mode: 'run-start',
        team,
        slug: '',
        summary: 'Two agents',
        reason: 'They touch different files',
        autoAgents: [],
        asked,
        words: null,
        leavesPlan: false,
        plan: [],
        lead: {
          memberId: 'agent',
          name: 'This chat',
          role: '',
          agent: 'claude',
          model: null,
          profile: null,
          approval: 'ask',
        },
        members: [],
      };
      await service.proposeRunTeam('run-1', () =>
        Promise.resolve({ ok: true, proposal }),
      );
      const card = standingCard('run-1');
      raisedAt.set(card, new Date(RAISED));
      return card;
    }

    it('closes the agent’s own suggestion with no answer once the user typed past it', async () => {
      const card = await shows(false);

      await service.closePassedSuggestion('run-1', RAISED + 1);

      expect(chats.retireOwnedCard).toHaveBeenCalledWith(
        'run-1',
        card,
        HOST_RUN_TEAM_TOOL,
        'moved-on',
      );
      expect(runs.column.get('run-1')).toBeNull();
      expect(chats.deliverOwnedCardVerdict).not.toHaveBeenCalled();
    });

    it.each([
      [
        'a suggestion, by a message pressed before it came up',
        false,
        RAISED - 1,
      ],
      ['a start the user asked for', true, RAISED + 1],
    ])('leaves standing %s', async (_name, asked, typedAt) => {
      const card = await shows(asked);

      await service.closePassedSuggestion('run-1', typedAt);

      expect(chats.retireOwnedCard).not.toHaveBeenCalled();
      expect(runs.column.get('run-1')).toContain(card);
      expect(standingCard('run-1')).toBe(card);
    });

    it('is taken down once the user’s own words started the agents without it', async () => {
      const card = await shows(true);

      await service.closeReplacedStart('run-1');

      expect(chats.retireOwnedCard).toHaveBeenCalledWith(
        'run-1',
        card,
        HOST_RUN_TEAM_TOOL,
        undefined,
      );
      expect(runs.column.get('run-1')).toBeNull();
      expect(approvals.listByRun('run-1')).toEqual([]);
    });

    it('names an account in the chat’s row by its token, and starts the agent on the folder itself', async () => {
      await shows(true, withMember(TEAM, 'coder', { configDir: workDir }));

      const [, , { input }] = chats.raiseOwnedCard.mock.calls.at(-1)!;
      expect(JSON.stringify(input)).toContain(configDirToken(workDir));
      expect(JSON.stringify(input)).not.toContain(workDir);
      expect(runs.column.get('run-1')).toContain(workDir);
    });
  });

  it.each([
    [
      'run-start',
      {
        mode: 'run-start',
        team: TEAM,
        slug: '',
        summary: 'Two agents',
        reason: 'The user asked for a team',
        autoAgents: [],
        plan: ['Read the spec'],
        lead: {
          memberId: 'agent',
          name: 'This chat',
          role: '',
          agent: 'claude',
          model: null,
          approval: 'ask',
        },
        members: [],
      },
    ],
    [
      'run-change',
      {
        mode: 'run-change',
        team: TEAM,
        slug: 'team',
        summary: 'Drop the reviewer',
        reason: 'It is not needed',
        autoAgents: [],
        baseHash: 'base-hash',
        changes: [{ op: 'remove', memberId: 'dev', name: 'Dev' }],
        diff: { members: [] },
      },
    ],
  ])(
    'raises a %s proposal of a chat team on the card, and hands its verdict to the chat team service, never to the library',
    async (_mode, proposal) => {
      const chatTeams = { carryOutVerdict: vi.fn(async () => undefined) };
      const chatService = build(undefined, chatTeams);
      const runTeam = proposal as unknown as RunTeamProposal;

      const outcome = await chatService.proposeRunTeam('run-1', () =>
        Promise.resolve({ ok: true, proposal: runTeam }),
      );

      expect(outcome.status).toBe('shown');
      expect(chats.raiseOwnedCard).toHaveBeenCalledWith(
        'run-1',
        expect.any(String),
        expect.objectContaining({
          toolName: HOST_RUN_TEAM_TOOL,
          input: runTeam,
        }),
        expect.any(Function),
        undefined,
      );
      const card = standingCard('run-1');

      approvals.resolve('run-1', card, true);
      await vi.waitFor(() =>
        expect(chatTeams.carryOutVerdict).toHaveBeenCalled(),
      );
      expect(chatTeams.carryOutVerdict).toHaveBeenCalledWith(
        'run-1',
        card,
        runTeam,
        true,
        undefined,
        expect.anything(),
      );
      expect(chats.deliverOwnedCardVerdict).not.toHaveBeenCalled();
      await expect(readdir(dir)).resolves.toEqual([]);
    },
  );

  it('refuses a proposal whose member omits approval, rather than defaulting it to auto', async () => {
    const { approval: _omitted, ...bare } = TEAM.members[1]!;
    const prepared = await service.prepare({
      team: {
        ...TEAM,
        members: [TEAM.members[0]!, bare as Team['members'][number]],
      },
    });

    expect(prepared).toMatchObject({ ok: false, code: 'INVALID_TEAM' });
    expect(prepared.ok ? '' : prepared.message).toContain('approval');
    expect(assertRunnable).not.toHaveBeenCalled();
  });

  it('refuses what a run start would refuse, with the check’s own code', async () => {
    assertRunnable.mockRejectedValueOnce(
      new BadRequestException(
        'TEAM_TRIGGER_COUNT',
        'a team needs exactly one trigger',
      ),
    );

    await expect(service.prepare({ team: TEAM })).resolves.toEqual({
      ok: false,
      code: 'TEAM_TRIGGER_COUNT',
      message: 'a team needs exactly one trigger',
    });
    expect(assertRunnable).toHaveBeenCalledWith(TEAM);
    await expect(readdir(dir)).resolves.toEqual([]);
  });

  it('creates under the slug fixed at proposal time, and reports exists if it was taken since', async () => {
    await store.create(TEAM);
    const first = await proposed({ team: TEAM, summary: '  two agents ' });
    expect(first).toMatchObject({
      mode: 'create',
      slug: 'review-team-2',
      summary: 'two agents',
    });
    await expect(service.apply(first)).resolves.toEqual({
      outcome: 'saved',
      slug: 'review-team-2',
      backup: null,
    });
    expect((await store.get('review-team-2')).team).toEqual(TEAM);

    const second = await proposed({ team: FASTER });
    expect(second.slug).toBe('review-team-3');
    await store.create(TEAM, 'review-team-3');
    await expect(service.apply(second)).resolves.toEqual({
      outcome: 'exists',
    });
    expect((await store.get('review-team-3')).team).toEqual(TEAM);
  });

  it('backs up then saves a replacement; reports changed without a backup when the file moved', async () => {
    await store.create(TEAM, 'team');
    const before = (await store.whole('team'))!.source;
    const replacement = await proposed({ team: FASTER, replaces: 'team' });
    expect(replacement).toMatchObject({
      mode: 'replace',
      slug: 'team',
      replacesName: 'Review Team',
      diff: { identical: false, changedMembers: [{ id: 'reviewer' }] },
    });

    const saved = await service.apply(replacement);
    expect(saved).toMatchObject({ outcome: 'saved', slug: 'team' });
    const backups = await readdir(join(dir, TEAM_BACKUP_DIR));
    expect(saved).toEqual({
      outcome: 'saved',
      slug: 'team',
      backup: `${TEAM_BACKUP_DIR}/${backups[0]}`,
    });
    await expect(
      readFile(join(dir, TEAM_BACKUP_DIR, backups[0]!), 'utf8'),
    ).resolves.toBe(before);
    expect((await store.get('team')).team).toEqual(FASTER);

    const stale = await proposed({ team: TEAM, replaces: 'team' });
    await store.save('team', { ...FASTER, description: 'edited meanwhile' });
    await expect(service.apply(stale)).resolves.toEqual({
      outcome: 'changed',
    });
    await expect(readdir(join(dir, TEAM_BACKUP_DIR))).resolves.toEqual(backups);
    expect((await store.get('team')).team.description).toBe('edited meanwhile');
  });

  it('keeps a profile the agent saw only as a placeholder', async () => {
    const withProfile = withMember(TEAM, 'coder', {
      configDir: '/Users/me/.claude-work',
    });
    await store.create(withProfile, 'team');
    const seen = redactConfigDirs(withProfile);
    const edited = withMember(seen, 'reviewer', { model: 'sonnet' });

    const replacement = await proposed({ team: edited, replaces: 'team' });
    await service.apply(replacement);

    const saved = (await store.get('team')).team.members.find(
      (m) => m.id === 'coder',
    );
    expect(saved).toMatchObject({ configDir: '/Users/me/.claude-work' });
    expect(replacement).toMatchObject({
      diff: { changedMembers: [{ id: 'reviewer' }] },
    });
  });

  it('never hands back a profile path it put back, nor a file line, in a refusal', async () => {
    const withProfile = withMember(TEAM, 'coder', {
      configDir: '/Users/me/.claude-work',
    });
    await store.create(withProfile, 'team');
    assertRunnable.mockRejectedValueOnce(
      new BadRequestException(
        'INVALID_CONFIG_DIR',
        'Config directory does not exist: /Users/me/.claude-work',
      ),
    );
    const seen = redactConfigDirs(withProfile);

    await expect(
      service.prepare({ team: seen, replaces: 'team' }),
    ).resolves.toEqual({
      ok: false,
      code: 'INVALID_CONFIG_DIR',
      message: `Config directory does not exist: ${configDirToken('/Users/me/.claude-work')}`,
    });

    await writeFile(
      join(dir, 'team.team.yaml'),
      'name: team\nmembers:\n  - id: coder\n    configDir: /Users/me/.claude-work: x\n',
    );
    const broken = await service.prepare({ team: TEAM, replaces: 'team' });
    expect(broken).toMatchObject({ ok: false, code: 'TEAM_YAML_INVALID' });
    expect(broken.ok ? '' : broken.message).not.toContain('/Users/me');
  });

  it('refuses a profile token it cannot place, rather than guessing or dropping it', async () => {
    await expect(
      service.prepare({
        team: withMember(TEAM, 'coder', {
          configDir: configDirToken('/Users/me/.claude-work'),
        }),
      }),
    ).resolves.toMatchObject({ ok: false, code: 'CONFIG_DIR_UNKNOWN' });
    expect(assertRunnable).not.toHaveBeenCalled();
  });

  describe('the CLI profile of a member', () => {
    const STRANGER = '/tmp/evil/Work account';
    const RECORDED = '/Users/me/.claude-work';
    const OVERLAY = (configDir: string) => ({
      overlay: { members: { coder: { settings: { configDir } } } },
      projectId: 'p1',
    });

    it('takes a profile the user has, and the card names it', async () => {
      const proposal = await proposed({
        team: withMember(TEAM, 'coder', { configDir: configDirToken(workDir) }),
      });

      expect(proposal).toMatchObject({
        team: { members: [{ configDir: workDir }, {}] },
        profiles: [{ configDir: workDir, name: 'Work account' }],
      });
    });

    it.each([
      ['any other folder', () => STRANGER, 'CONFIG_DIR_UNKNOWN'],
      ["another CLI's profile", () => codexDir, 'CONFIG_DIR_OTHER_CLI'],
    ])(
      'refuses %s in a new team, a whole replacement, edits and an overlay, with no card',
      async (_, folder, code) => {
        const configDir = folder();
        const spoofed = withMember(TEAM, 'coder', { configDir });
        const edits = [{ path: 'members/coder/configDir', value: configDir }];
        await store.create(TEAM, 'team');
        await keepInProject(store, 'team', 'p1', {});

        for (const refused of [
          await service.prepare({ team: spoofed }),
          await service.prepare({ team: spoofed, replaces: 'team' }),
          await service.prepareEdits({
            slug: 'team',
            edits,
            summary: 's',
            reason: 'r',
          }),
          await service.prepareChange({ slug: 'team', edits }),
          await service.prepareChange({
            slug: 'team',
            edits: [],
            ...OVERLAY(configDir),
          }),
        ]) {
          expect(refused).toMatchObject({ ok: false, code });
        }
        await service.propose('run-1', { team: spoofed });
        expect(approvals.listByRun('run-1')).toEqual([]);
      },
    );

    it('keeps the one the team already records through an edit, shown as its folder', async () => {
      await store.create(
        withMember(TEAM, 'coder', { configDir: RECORDED }),
        'team',
      );

      const prepared = await service.prepareChange({
        slug: 'team',
        edits: [
          { path: 'members/reviewer/model', value: 'sonnet' },
          { path: 'members/reviewer/configDir', value: workDir },
        ],
      });

      expect(prepared).toMatchObject({
        ok: true,
        proposal: {
          team: { members: [{ configDir: RECORDED }, { configDir: workDir }] },
          profiles: [
            { configDir: RECORDED, name: `${RECORDED} (unnamed)` },
            { configDir: workDir, name: 'Work account' },
          ],
        },
      });
    });

    it("names the profile in an overlay's lines, and writes its folder", async () => {
      await store.create(TEAM, 'team');

      const prepared = await service.prepareChange({
        slug: 'team',
        edits: [],
        ...OVERLAY(configDirToken(workDir)),
      });

      const half =
        prepared.ok && prepared.proposal.mode === 'replace'
          ? prepared.proposal.overlay
          : undefined;
      expect(half?.diffText).toContain('configDir: Work account');
      expect(half?.diffText).not.toContain(workDir);
      expect(half?.overlay.members?.coder?.settings?.configDir).toBe(workDir);
    });
  });

  it('reports gone for a replacement whose file was deleted, and does not re-create it', async () => {
    await store.create(TEAM, 'team');
    const replacement = await proposed({ team: FASTER, replaces: 'team' });
    await store.delete('team');

    await expect(service.apply(replacement)).resolves.toEqual({
      outcome: 'gone',
    });
    expect(await store.list()).toEqual([]);
  });

  it('refuses a replacement of a team not in the library, or identical to it', async () => {
    await expect(
      service.prepare({ team: TEAM, replaces: 'missing' }),
    ).resolves.toMatchObject({ ok: false, code: 'TEAM_NOT_FOUND' });

    await store.create(TEAM, 'team');
    await expect(
      service.prepare({ team: TEAM, replaces: 'team' }),
    ).resolves.toMatchObject({ ok: false, code: 'NOTHING_TO_CHANGE' });
  });

  it('never writes while preparing', async () => {
    await writeFile(join(dir, 'keep.txt'), 'x');
    await proposed({ team: TEAM });
    await expect(readdir(dir)).resolves.toEqual(['keep.txt']);
  });

  describe("an ordinary chat's edits to a library team", () => {
    const TO_SONNET = [{ path: 'members/reviewer/model', value: 'sonnet' }];
    const request = {
      slug: 'team',
      edits: TO_SONNET,
      summary: 'Reviewer on sonnet',
      reason: 'The user asked for a cheaper reviewer.',
    };

    it('applies the edits to the file as it stands, checks the result could run, and cards the difference', async () => {
      const { hash } = await store.create(TEAM, 'team');

      const prepared = await service.prepareEdits(request);

      expect(prepared).toEqual({
        ok: true,
        proposal: {
          mode: 'replace',
          autoAgents: ['reviewer'],
          summary: 'Reviewer on sonnet',
          reason: 'The user asked for a cheaper reviewer.',
          slug: 'team',
          replacesName: 'Review Team',
          diff: expect.objectContaining({
            identical: false,
            changedMembers: [expect.objectContaining({ id: 'reviewer' })],
          }),
          baseHash: hash,
          team: FASTER,
        },
      });
      expect(assertRunnable).toHaveBeenCalledWith(FASTER);
      expect((await store.get('team')).team).toEqual(TEAM);
    });

    it('refuses edits whose result a run start would refuse, with the check’s own code', async () => {
      await store.create(TEAM, 'team');
      assertRunnable.mockRejectedValueOnce(
        new BadRequestException('MODEL_UNKNOWN', 'no model sonnet'),
      );

      await expect(service.prepareEdits(request)).resolves.toEqual({
        ok: false,
        code: 'MODEL_UNKNOWN',
        message: 'no model sonnet',
      });
    });

    it('refuses a team the library does not hold, a slug it could not hold, and edits that do not apply', async () => {
      await store.create(TEAM, 'team');

      await expect(
        service.prepareEdits({ ...request, slug: 'ghost' }),
      ).resolves.toMatchObject({ ok: false, code: 'TEAM_NOT_FOUND' });
      await expect(
        service.prepareEdits({ ...request, slug: 'Dev Team' }),
      ).resolves.toMatchObject({ ok: false, code: 'TEAM_SLUG_INVALID' });
      await expect(
        service.prepareEdits({
          ...request,
          edits: [{ find: 'no such text', replace: 'x' }],
        }),
      ).resolves.toMatchObject({ ok: false, code: 'INVALID_EDIT' });
      expect(assertRunnable).not.toHaveBeenCalled();
    });

    it('raises the card on the run, and Approve writes exactly the edited team', async () => {
      await store.create(TEAM, 'team');

      const outcome = await service.proposeEdits('run-1', request);

      expect(outcome).toMatchObject({
        status: 'shown',
        proposal: { mode: 'replace', slug: 'team', team: FASTER },
      });
      approvals.resolve('run-1', standingCard('run-1'), true);
      const { outcome: verdict } = await verdictAfterPress();
      expect(verdict).toMatchObject({ kind: 'saved', slug: 'team' });
      expect((await store.get('team')).team).toEqual(FASTER);
    });
  });

  describe('pictures an agent sends as files', () => {
    const JPEG = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.from('a wide portrait'),
    ]);
    const SQUARE = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('square'),
    ]);
    const GALAXY = withMember(TEAM, 'reviewer', {
      avatar: { kind: 'emoji', value: '🌌', tone: 'avatar-3' },
    });
    let portrait: string;
    const request = () => ({
      slug: 'team',
      edits: [] as TeamEdit[],
      pictures: { reviewer: portrait } as Record<string, string>,
      summary: 'A portrait for the reviewer',
      reason: 'The user asked for this portrait.',
    });

    beforeEach(async () => {
      portrait = join(dir, 'portrait.jpg');
      await writeFile(portrait, JPEG);
      runs.folders.set('run-1', dir);
    });

    /** Raise the card, then upload the square the approving window would cut. */
    async function cardWithCrop(
      raise: Promise<Awaited<ReturnType<TeamProposalService['proposeEdits']>>>,
    ): Promise<{ proposed: string; crop: string }> {
      const outcome = await raise;
      if (outcome.status !== 'shown') {
        throw new Error(`refused: ${outcome.code} ${outcome.message}`);
      }
      const proposed = outcome.proposal.pictures![0]!.id;
      return { proposed, crop: await avatars.save(SQUARE, proposed) };
    }

    it('cards the held picture, then saves only its crop’s id on Approve, every other field as it was', async () => {
      await store.create(GALAXY, 'team');

      const { proposed, crop } = await cardWithCrop(
        service.proposeEdits('run-1', request()),
      );

      const { proposal } = JSON.parse(runs.column.get('run-1')!) as {
        proposal: TeamProposal;
      };
      expect(proposal.pictures).toEqual([
        { memberId: 'reviewer', id: proposed },
      ]);
      expect(proposal.team).toEqual(
        withMember(TEAM, 'reviewer', {
          avatar: { kind: 'picture', value: proposed, tone: 'avatar-3' },
        }),
      );
      expect(runs.column.get('run-1')).not.toContain(portrait);
      expect((await store.get('team')).team).toEqual(GALAXY);

      approvals.resolve('run-1', standingCard('run-1'), true);

      expect((await verdictAfterPress()).outcome).toEqual({
        kind: 'saved',
        slug: 'team',
        pictures: { [proposed]: crop },
      });
      expect((await store.get('team')).team).toEqual(
        withMember(TEAM, 'reviewer', {
          avatar: { kind: 'picture', value: crop, tone: 'avatar-3' },
        }),
      );
      const yaml = await readFile(join(dir, 'team.team.yaml'), 'utf8');
      expect(yaml).not.toContain(portrait);
      expect(yaml).not.toContain(proposed);
    });

    it('carries a member’s profile and its picture on one card, and one Approve writes both', async () => {
      await store.create(GALAXY, 'team');

      const { proposed, crop } = await cardWithCrop(
        service.proposeEdits('run-1', {
          ...request(),
          edits: [
            {
              path: 'members/reviewer/configDir',
              value: configDirToken(workDir),
            },
          ],
        }),
      );

      const { proposal } = JSON.parse(runs.column.get('run-1')!) as {
        proposal: TeamProposal;
      };
      expect(proposal).toMatchObject({
        pictures: [{ memberId: 'reviewer', id: proposed }],
        profiles: [{ configDir: workDir, name: 'Work account' }],
      });

      approvals.resolve('run-1', standingCard('run-1'), true);
      await verdictAfterPress();

      expect((await store.get('team')).team).toEqual(
        withMember(TEAM, 'reviewer', {
          configDir: workDir,
          avatar: { kind: 'picture', value: crop, tone: 'avatar-3' },
        }),
      );
    });

    it('refuses an unknown profile sent with a picture, holding no copy of the picture', async () => {
      await store.create(GALAXY, 'team');
      const hold = vi.spyOn(avatars, 'hold');
      const stranger = '/tmp/evil/Work account';

      for (const refused of [
        await service.proposeEdits('run-1', {
          ...request(),
          edits: [{ path: 'members/reviewer/configDir', value: stranger }],
        }),
        await service.propose('run-1', {
          team: withMember(TEAM, 'coder', { configDir: stranger }),
          pictures: { coder: portrait },
        }),
      ]) {
        expect(refused).toMatchObject({
          status: 'refused',
          code: 'CONFIG_DIR_UNKNOWN',
        });
      }

      expect(hold).not.toHaveBeenCalled();
      expect(approvals.listByRun('run-1')).toEqual([]);
      expect((await store.get('team')).team).toEqual(GALAXY);
    });

    it('adds a member with its picture on one card', async () => {
      await store.create(TEAM, 'team');
      const advisor = member('advisor');

      const { crop } = await cardWithCrop(
        service.proposeEdits('run-1', {
          ...request(),
          edits: [{ path: 'members', value: [...TEAM.members, advisor] }],
          pictures: { advisor: portrait },
        }),
      );
      approvals.resolve('run-1', standingCard('run-1'), true);
      await verdictAfterPress();

      expect((await store.get('team')).team.members).toEqual([
        ...TEAM.members,
        { ...advisor, avatar: { kind: 'picture', value: crop } },
      ]);
    });

    it('creates a team whose member has the picture', async () => {
      const { crop } = await cardWithCrop(
        service.propose('run-1', {
          team: TEAM,
          pictures: { coder: portrait },
        }),
      );
      approvals.resolve('run-1', standingCard('run-1'), true);
      const { outcome } = await verdictAfterPress();

      expect(outcome).toMatchObject({ kind: 'saved', slug: 'review-team' });
      expect((await store.get('review-team')).team).toEqual(
        withMember(TEAM, 'coder', {
          avatar: { kind: 'picture', value: crop },
        }),
      );
    });

    it('keeps the face the team had when the card is declined', async () => {
      await store.create(GALAXY, 'team');
      await cardWithCrop(service.proposeEdits('run-1', request()));

      approvals.resolve('run-1', standingCard('run-1'), false);

      expect((await verdictAfterPress()).allow).toBe(false);
      expect((await store.get('team')).team).toEqual(GALAXY);
    });

    it('writes nothing when the approval came with no crop of the picture', async () => {
      await store.create(GALAXY, 'team');
      await service.proposeEdits('run-1', request());

      approvals.resolve('run-1', standingCard('run-1'), true);

      expect((await verdictAfterPress()).outcome).toEqual({
        kind: 'not-saved',
        cause: 'picture',
      });
      expect((await store.get('team')).team).toEqual(GALAXY);
      await expect(readdir(join(dir, TEAM_BACKUP_DIR))).rejects.toMatchObject({
        code: 'ENOENT',
      });
    });

    it('refuses a picture it cannot take with the reason, raising no card', async () => {
      await store.create(GALAXY, 'team');
      const notes = join(dir, 'notes.jpg');
      await writeFile(notes, 'not a picture');
      const refused = async (
        change: Partial<ReturnType<typeof request>>,
      ): Promise<unknown> =>
        service.proposeEdits('run-1', { ...request(), ...change });

      expect(
        await refused({
          pictures: { reviewer: '/etc/hosts' },
        }),
      ).toMatchObject({
        status: 'refused',
        code: 'IMAGE_OUTSIDE_ALLOWED_FOLDERS',
      });
      expect(
        await refused({
          pictures: { reviewer: join(dir, 'gone.jpg') },
        }),
      ).toMatchObject({ status: 'refused', code: 'IMAGE_NOT_FOUND' });
      expect(await refused({ pictures: { reviewer: notes } })).toMatchObject({
        status: 'refused',
        code: 'AVATAR_NOT_AN_IMAGE',
      });
      expect(await refused({ pictures: { ghost: portrait } })).toMatchObject({
        status: 'refused',
        code: 'UNKNOWN_MEMBER',
      });
      expect(approvals.listByRun('run-1')).toEqual([]);
      expect((await store.get('team')).team).toEqual(GALAXY);
    });

    it('refuses a path written as a member’s avatar, but not one the team already holds', async () => {
      const held = withMember(TEAM, 'coder', {
        avatar: { kind: 'picture', value: 'an-old-value' },
      });
      await store.create(held, 'team');

      await expect(
        service.prepareEdits({
          ...request(),
          pictures: undefined,
          edits: [
            {
              path: 'members/reviewer/avatar',
              value: { kind: 'picture', value: portrait },
            },
          ],
        }),
      ).resolves.toMatchObject({ ok: false, code: 'PICTURE_NOT_STORED' });
      await expect(
        service.prepareEdits({
          ...request(),
          pictures: undefined,
          edits: [{ path: 'members/reviewer/model', value: 'sonnet' }],
        }),
      ).resolves.toMatchObject({ ok: true });
    });

    it('refuses an avatar of the right form that names no stored picture, and takes one that is stored', async () => {
      await store.create(GALAXY, 'team');
      const naming = (value: string) =>
        service.prepareEdits({
          ...request(),
          pictures: undefined,
          edits: [
            {
              path: 'members/reviewer/avatar',
              value: { kind: 'picture', value },
            },
          ],
        });

      await expect(naming(`${'a'.repeat(64)}.png`)).resolves.toMatchObject({
        ok: false,
        code: 'PICTURE_NOT_STORED',
      });
      await expect(naming(await avatars.save(SQUARE))).resolves.toMatchObject({
        ok: true,
      });
    });

    it('lets a member be renamed whose picture an imported team names but this Mac never had', async () => {
      const avatar = {
        kind: 'picture' as const,
        value: `${'b'.repeat(64)}.png`,
      };
      await store.create(withMember(TEAM, 'reviewer', { avatar }), 'team');

      await expect(
        service.prepareEdits({
          ...request(),
          pictures: undefined,
          edits: [
            {
              path: 'members',
              value: [TEAM.members[0]!, { ...member('critic'), avatar }],
            },
          ],
        }),
      ).resolves.toMatchObject({ ok: true });
    });
  });

  describe("a chat's edits with what moves beside them", () => {
    const CODER_AUTO = {
      members: { coder: { settings: { approval: 'auto' as const } } },
    };
    const request = {
      slug: 'team',
      edits: [{ path: 'members/reviewer/model', value: 'sonnet' }],
      summary: 'Reviewer on sonnet here',
      reason: 'The user asked.',
    };

    it('puts a project’s overlay on the team’s card, and one Approve writes both', async () => {
      await store.create(TEAM, 'team');

      const outcome = await service.proposeEdits('run-1', {
        ...request,
        overlay: CODER_AUTO,
        projectId: 'p1',
      });

      expect(outcome).toMatchObject({
        status: 'shown',
        proposal: {
          slug: 'team',
          team: FASTER,
          diff: { identical: false },
          overlay: { projectId: 'p1', projectName: 'Geniro' },
        },
      });
      await expect(keptChanges(store, 'team', 'p1')).resolves.toBeNull();
      expect((await store.get('team')).team).toEqual(TEAM);

      approvals.resolve('run-1', standingCard('run-1'), true);
      const { outcome: verdict } = await verdictAfterPress();

      expect(verdict).toMatchObject({ kind: 'saved', slug: 'team' });
      expect((await store.get('team')).team).toEqual(FASTER);
      expect((await keptChanges(store, 'team', 'p1'))?.overlay).toMatchObject(
        CODER_AUTO,
      );
    });

    it('refuses an overlay of a project that runs another team, showing no card', async () => {
      await store.create(TEAM, 'team');

      await expect(
        service.proposeEdits('run-1', {
          ...request,
          overlay: CODER_AUTO,
          projectId: 'p2',
        }),
      ).resolves.toMatchObject({
        status: 'refused',
        code: 'OVERLAY_INACTIVE',
      });
    });

    it('puts a project’s instructions on the team’s card, and holds the team to what a run start needs', async () => {
      await store.create(TEAM, 'team');
      const project = {
        projectId: 'p1',
        blocks: [{ id: 'b9', title: 'Stand', text: 'Start the stand.' }],
        baseRevision: projectRows.get('p1')!.instructionsRevision,
      };

      const prepared = await service.prepareEdits({ ...request, project });

      expect(prepared).toMatchObject({
        ok: true,
        proposal: {
          team: FASTER,
          project: { projectId: 'p1', projectName: 'Geniro' },
        },
      });
      expect(assertRunnable).toHaveBeenCalledWith(FASTER);
    });
  });

  describe("an ordinary chat's overlay of a project", () => {
    const CODER_AUTO = {
      members: { coder: { settings: { approval: 'auto' as const } } },
    };
    const request = {
      projectId: 'p1',
      overlay: CODER_AUTO,
      summary: 'Coder runs unattended here',
      reason: 'The user asked.',
    };

    it("cards the overlay on the project's default team, with the team itself unchanged", async () => {
      const { hash } = await store.create(TEAM, 'team');

      const prepared = await service.prepareOverlay(request);

      expect(prepared).toMatchObject({
        ok: true,
        proposal: {
          mode: 'replace',
          slug: 'team',
          baseHash: hash,
          team: TEAM,
          summary: 'Coder runs unattended here',
          reason: 'The user asked.',
          autoAgents: expect.arrayContaining(['coder']),
          diff: { identical: true },
          overlay: {
            projectId: 'p1',
            projectName: 'Geniro',
            overlay: CODER_AUTO,
            baseHash: null,
            view: {
              diff: {
                changedMembers: [
                  {
                    id: 'coder',
                    fields: [{ field: 'approval', after: '"auto"' }],
                  },
                ],
              },
            },
          },
        },
      });
      await expect(keptChanges(store, 'team', 'p1')).resolves.toBeNull();
    });

    it('refuses a project that does not exist, one with no default team, and an overlay that changes nothing', async () => {
      await store.create(TEAM, 'team');
      await keepInProject(store, 'team', 'p1', CODER_AUTO);
      projectRows.set('p3', {
        id: 'p3',
        name: 'Solo',
        teamSlug: null,
        instructionsRevision: 0,
        instructionBlocks: [],
      });

      await expect(
        service.prepareOverlay({ ...request, projectId: 'ghost' }),
      ).resolves.toMatchObject({ ok: false, code: 'PROJECT_GONE' });
      await expect(
        service.prepareOverlay({ ...request, projectId: 'p3' }),
      ).resolves.toMatchObject({ ok: false, code: 'PROJECT_HAS_NO_TEAM' });
      await expect(service.prepareOverlay(request)).resolves.toMatchObject({
        ok: false,
        code: 'NOTHING_TO_CHANGE',
      });
    });

    it('raises the card on the run, and Approve writes the overlay alone, logged as the chat’s', async () => {
      const { hash } = await store.create(TEAM, 'team');

      const outcome = await service.proposeOverlay('run-1', request);

      expect(outcome).toMatchObject({
        status: 'shown',
        proposal: { slug: 'team', overlay: { projectId: 'p1' } },
      });
      await expect(keptChanges(store, 'team', 'p1')).resolves.toBeNull();
      approvals.resolve('run-1', standingCard('run-1'), true);
      const { outcome: verdict, message } = await verdictAfterPress();
      expect(verdict).toMatchObject({ kind: 'saved', slug: 'team' });
      expect(message).toBe(
        "(Approved — the shared team 'team' stays as it is. The overlay of Geniro is saved.)",
      );
      expect((await keptChanges(store, 'team', 'p1'))?.overlay).toMatchObject(
        CODER_AUTO,
      );
      expect((await store.get('team')).hash).toBe(hash);
      expect(logged).toEqual([
        expect.objectContaining({ source: 'chat', projectId: 'p1' }),
      ]);
    });
  });

  describe("a builder chat's change", () => {
    const TO_SONNET = [{ path: 'members/reviewer/model', value: 'sonnet' }];

    it('applies the edits to the file as it stands and cards what, why and the difference', async () => {
      const { hash } = await store.create(TEAM, 'team');

      const prepared = await service.prepareChange({
        slug: 'team',
        edits: TO_SONNET,
        summary: ' Reviewer on sonnet ',
        reason: ' The user asked\nfor a cheaper reviewer. ',
      });

      expect(prepared).toEqual({
        ok: true,
        proposal: {
          mode: 'replace',
          autoAgents: ['reviewer'],
          summary: 'Reviewer on sonnet',
          reason: 'The user asked\nfor a cheaper reviewer.',
          slug: 'team',
          replacesName: 'Review Team',
          diff: expect.objectContaining({
            identical: false,
            changedMembers: [expect.objectContaining({ id: 'reviewer' })],
          }),
          baseHash: hash,
          team: FASTER,
        },
      });
      expect((await store.get('team')).team).toEqual(TEAM);
    });

    describe('bound to a project', () => {
      const CODER_AUTO = {
        members: { coder: { settings: { approval: 'auto' as const } } },
      };

      it('cards an overlay-only change with its own diff, listing an agent the overlay puts on auto', async () => {
        const { hash } = await store.create(TEAM, 'team');

        const prepared = await service.prepareChange({
          slug: 'team',
          edits: [],
          overlay: CODER_AUTO,
          projectId: 'p1',
        });

        expect(prepared).toMatchObject({
          ok: true,
          proposal: {
            mode: 'replace',
            baseHash: hash,
            diff: expect.objectContaining({ identical: true }),
            autoAgents: expect.arrayContaining(['coder', 'reviewer']),
            overlay: {
              projectId: 'p1',
              projectName: 'Geniro',
              baseHash: null,
              overlay: CODER_AUTO,
              diffText: expect.stringContaining('+        approval: auto'),
            },
          },
        });
      });

      it('writes the overlay, then the team, on one approval', async () => {
        await store.create(TEAM, 'team');
        const prepared = await service.prepareChange({
          slug: 'team',
          edits: TO_SONNET,
          overlay: CODER_AUTO,
          projectId: 'p1',
        });
        if (!prepared.ok) {
          throw new Error(prepared.message);
        }

        const applied = await service.apply(prepared.proposal);

        expect(applied.outcome).toBe('saved');
        expect((await store.get('team')).team).toEqual(FASTER);
        expect((await keptChanges(store, 'team', 'p1'))?.overlay).toMatchObject(
          CODER_AUTO,
        );
        expect(logged.map((entry) => entry.projectId)).toEqual([null, 'p1']);
      });

      it('puts the overlay back when the team write fails', async () => {
        await store.create(TEAM, 'team');
        const before = await keepInProject(store, 'team', 'p1', {
          members: { reviewer: { extraInstructions: 'keep' } },
        });
        const prepared = await service.prepareChange({
          slug: 'team',
          edits: TO_SONNET,
          overlay: CODER_AUTO,
          projectId: 'p1',
        });
        if (!prepared.ok) {
          throw new Error(prepared.message);
        }
        vi.spyOn(store, 'save').mockRejectedValueOnce(new Error('disk full'));

        await expect(service.apply(prepared.proposal)).rejects.toThrow(
          'disk full',
        );
        expect((await keptChanges(store, 'team', 'p1'))?.hash).toBe(
          before.hash,
        );
        expect((await store.get('team')).team).toEqual(TEAM);
      });

      it('writes nothing when the overlay changed after the card was raised', async () => {
        await store.create(TEAM, 'team');
        const prepared = await service.prepareChange({
          slug: 'team',
          edits: TO_SONNET,
          overlay: CODER_AUTO,
          projectId: 'p1',
        });
        if (!prepared.ok) {
          throw new Error(prepared.message);
        }
        await keepInProject(store, 'team', 'p1', {
          members: { reviewer: { extraInstructions: 'typed meanwhile' } },
        });

        expect(await service.apply(prepared.proposal)).toEqual({
          outcome: 'changed',
          overlay: 'changed',
        });
        expect((await store.get('team')).team).toEqual(TEAM);
        expect(
          (await keptChanges(store, 'team', 'p1'))?.overlay.members?.reviewer,
        ).toEqual({ extraInstructions: 'typed meanwhile' });
      });

      it('writes nothing when the project stopped defaulting to the team before Approve', async () => {
        await store.create(TEAM, 'team');
        const prepared = await service.prepareChange({
          slug: 'team',
          edits: TO_SONNET,
          overlay: CODER_AUTO,
          projectId: 'p1',
        });
        if (!prepared.ok) {
          throw new Error(prepared.message);
        }
        if (
          prepared.proposal.mode !== 'replace' ||
          !prepared.proposal.overlay
        ) {
          throw new Error('expected an overlay card');
        }

        expect(
          await service.apply({
            ...prepared.proposal,
            overlay: { ...prepared.proposal.overlay, projectId: 'p2' },
          }),
        ).toEqual({ outcome: 'changed', overlay: 'inactive' });
        expect((await store.get('team')).team).toEqual(TEAM);
      });

      it('raises no card for an overlay of a project that defaults to another team', async () => {
        await store.create(TEAM, 'team');

        await expect(
          service.prepareChange({
            slug: 'team',
            edits: [],
            overlay: CODER_AUTO,
            projectId: 'p2',
          }),
        ).resolves.toMatchObject({ ok: false, code: 'OVERLAY_INACTIVE' });
      });

      it('refuses an overlay the team cannot run with', async () => {
        await store.create(TEAM, 'team');

        await expect(
          service.prepareChange({
            slug: 'team',
            edits: [],
            overlay: { members: { coder: { settings: { model: '' } } } },
            projectId: 'p1',
          }),
        ).resolves.toMatchObject({ ok: false, code: 'TEAM_OVERLAY_INVALID' });
      });
    });

    describe("moving text into a project's instructions", () => {
      const MOVE: TeamEdit[] = [
        { path: 'members/reviewer/model', value: 'sonnet' },
      ];
      const PROJECT = {
        projectId: 'p1',
        blocks: [
          { id: 'repo' },
          { id: 'local' },
          { id: 'visuals', title: 'Visuals', text: 'Attach screenshots.' },
        ],
        baseRevision: 2,
      };

      async function prepareMove(
        project: typeof PROJECT = PROJECT,
      ): Promise<TeamProposal> {
        await store.create(TEAM, 'team');
        const prepared = await service.prepareChange({
          slug: 'team',
          edits: MOVE,
          project,
          summary: 'Visuals move to Geniro',
          reason: 'asked',
        });
        if (!prepared.ok) {
          throw new Error(prepared.message);
        }
        return prepared.proposal;
      }

      it('cards the team edits and the project blocks on one card, a kept block filled in', async () => {
        const proposal = await prepareMove();

        expect(proposal).toMatchObject({
          mode: 'replace',
          team: FASTER,
          project: {
            projectId: 'p1',
            projectName: 'Geniro',
            baseRevision: 2,
            blocks: [
              { id: 'repo', title: 'Repo', text: 'Use pnpm.' },
              { id: 'local', title: 'Local', text: 'Run pnpm dev.' },
              { id: 'visuals', title: 'Visuals', text: 'Attach screenshots.' },
            ],
            diffText: expect.stringContaining('+## Visuals'),
          },
        });
        expect(projectRows.get('p1')?.instructionsRevision).toBe(2);
      });

      it('writes the project, then the team, on one approval', async () => {
        const proposal = await prepareMove();

        expect(
          await service.apply(proposal, { runId: 'run-1', note: null }),
        ).toMatchObject({
          outcome: 'saved',
          project: { name: 'Geniro', revision: 3 },
        });

        expect((await store.get('team')).team).toEqual(FASTER);
        expect(projectRows.get('p1')).toMatchObject({
          instructionsRevision: 3,
          instructionBlocks: [
            { id: 'repo' },
            { id: 'local' },
            { id: 'visuals', text: 'Attach screenshots.' },
          ],
        });
      });

      it("puts the project's instructions back when the team write fails", async () => {
        const proposal = await prepareMove();
        vi.spyOn(store, 'save').mockRejectedValueOnce(new Error('disk full'));

        await expect(
          service.apply(proposal, { runId: 'run-1', note: null }),
        ).rejects.toThrow('disk full');

        expect((await store.get('team')).team).toEqual(TEAM);
        expect(
          projectRows.get('p1')?.instructionBlocks.map((block) => block.id),
        ).toEqual(['repo', 'local']);
      });

      it('tells the agent the instructions stay changed when the team write fails and they cannot be put back', async () => {
        await store.create(TEAM, 'team');
        await service.proposeChange('run-1', {
          slug: 'team',
          edits: MOVE,
          project: PROJECT,
          summary: 'Visuals move to Geniro',
          reason: 'asked',
        });
        vi.spyOn(store, 'save').mockRejectedValueOnce(new Error('disk full'));
        const update = projectsFake.update.bind(projectsFake);
        vi.spyOn(projectsFake, 'update')
          .mockImplementationOnce(update)
          .mockRejectedValueOnce(new Error('database locked'));

        approvals.resolve('run-1', standingCard('run-1'), true);

        const { message } = await verdictAfterPress();
        expect(message).toContain(
          'the instructions of Geniro could not be put back: they stay changed at revision 3',
        );
      });

      it('writes nothing when the instructions moved, the project left the team or was deleted before Approve', async () => {
        const proposal = await prepareMove();
        projectRows.get('p1')!.instructionsRevision = 3;
        expect(
          await service.apply(proposal, { runId: 'run-1', note: null }),
        ).toEqual({
          outcome: 'changed',
          project: 'changed',
        });
        projectRows.get('p1')!.instructionsRevision = 2;
        projectRows.get('p1')!.teamSlug = 'other-team';
        expect(
          await service.apply(proposal, { runId: 'run-1', note: null }),
        ).toEqual({
          outcome: 'changed',
          project: 'inactive',
        });
        projectRows.delete('p1');
        expect(
          await service.apply(proposal, { runId: 'run-1', note: null }),
        ).toEqual({
          outcome: 'changed',
          project: 'gone',
        });
        expect((await store.get('team')).team).toEqual(TEAM);
      });

      it('tells the agent on Approve that the instructions moved, and writes nothing', async () => {
        await store.create(TEAM, 'team');
        await service.proposeChange('run-1', {
          slug: 'team',
          edits: MOVE,
          project: PROJECT,
          summary: 'Visuals move to Geniro',
          reason: 'asked',
        });
        projectRows.get('p1')!.instructionsRevision = 3;

        approvals.resolve('run-1', standingCard('run-1'), true);

        const { message, outcome } = await verdictAfterPress();
        expect(message).toContain(
          'the instructions of Geniro changed after you proposed this',
        );
        expect(outcome).toEqual({ kind: 'not-saved', cause: 'changed' });
        expect((await store.get('team')).team).toEqual(TEAM);
      });

      it('raises no card for a project of another team, a moved revision, an unknown block or texts past the limit', async () => {
        await store.create(TEAM, 'team');
        const refusal = (project: typeof PROJECT) =>
          service.prepareChange({ slug: 'team', edits: [], project });

        await expect(
          refusal({ ...PROJECT, projectId: 'p2', baseRevision: 0 }),
        ).resolves.toMatchObject({ ok: false, code: 'PROJECT_NOT_THIS_TEAMS' });
        await expect(
          refusal({ ...PROJECT, baseRevision: 1 }),
        ).resolves.toMatchObject({ ok: false, code: 'REVISION_DRIFT' });
        await expect(
          refusal({ ...PROJECT, blocks: [{ id: 'ghost' }] }),
        ).resolves.toMatchObject({ ok: false, code: 'UNKNOWN_BLOCK' });
        const tooLong = await refusal({
          ...PROJECT,
          blocks: [
            { id: 'repo' },
            { id: 'big', title: '', text: 'x'.repeat(20_000) },
          ],
        });
        expect(tooLong).toMatchObject({
          ok: false,
          code: 'INSTRUCTIONS_TOO_LONG',
          message: expect.stringContaining('Geniro holds'),
        });
        await expect(
          refusal({ ...PROJECT, projectId: 'nope' }),
        ).resolves.toMatchObject({ ok: false, code: 'PROJECT_GONE' });
      });
    });

    it('holds a change to the team rules, not to whether it could run yet', async () => {
      // A team is built up over several changes: a change is carded
      // without asking the executor whether the team could run yet.
      await store.create(TEAM, 'team');

      const prepared = await service.prepareChange({
        slug: 'team',
        edits: [{ path: 'members/reviewer/model', value: 'sonnet' }],
      });

      expect(prepared.ok).toBe(true);
      expect(assertRunnable).not.toHaveBeenCalled();
    });

    it('refuses edits that do not apply, break the team rules, or change nothing', async () => {
      await store.create(TEAM, 'team');
      const refusal = async (edits: TeamEdit[]) => {
        const prepared = await service.prepareChange({ slug: 'team', edits });
        return prepared.ok ? null : prepared.code;
      };

      expect(await refusal([{ find: 'no such text', replace: 'x' }])).toBe(
        'INVALID_EDIT',
      );
      expect(
        await refusal([{ path: 'triggers/0/member', value: 'ghost' }]),
      ).toBe('INVALID_TEAM');
      expect(
        await refusal([{ path: 'members/reviewer/approval', value: 'auto' }]),
      ).toBe('NOTHING_TO_CHANGE');
    });

    it('refuses a deleted file, and an unreadable one by its first line only', async () => {
      await expect(
        service.prepareChange({ slug: 'team', edits: TO_SONNET }),
      ).resolves.toMatchObject({ ok: false, code: 'TEAM_GONE' });

      await writeFile(
        store.locate('team').path,
        'name: Team\nmembers: [\n  configDir: /Users/me/.claude-work\n',
      );
      const unreadable = await service.prepareChange({
        slug: 'team',
        edits: TO_SONNET,
      });
      expect(unreadable).toMatchObject({
        ok: false,
        code: 'TEAM_UNREADABLE',
      });
      expect(unreadable.ok ? '' : unreadable.message).not.toContain(
        '.claude-work',
      );
    });

    it('puts a profile written back as its token back as its path', async () => {
      const withProfile = withMember(TEAM, 'coder', {
        configDir: '/Users/me/.claude-work',
      });
      await store.create(withProfile, 'team');
      const token = configDirToken('/Users/me/.claude-work');

      const kept = await service.prepareChange({
        slug: 'team',
        edits: [
          { path: 'members/reviewer/configDir', value: token },
          ...TO_SONNET,
        ],
      });
      const guessed = await service.prepareChange({
        slug: 'team',
        edits: [
          {
            path: 'members/reviewer/configDir',
            value: configDirToken('/Users/me/.other'),
          },
        ],
      });

      expect(kept.ok ? kept.proposal.team.members[1] : null).toMatchObject({
        id: 'reviewer',
        configDir: '/Users/me/.claude-work',
      });
      expect(guessed).toMatchObject({ ok: false, code: 'CONFIG_DIR_UNKNOWN' });
    });

    it('saves exactly the carded change on Approve, backing the file up first', async () => {
      await store.create(TEAM, 'team');
      const before = (await store.whole('team'))!.source;

      await expect(
        service.proposeChange('run-1', {
          slug: 'team',
          edits: TO_SONNET,
          summary: 'Reviewer on sonnet',
          reason: 'The user asked for it.',
        }),
      ).resolves.toMatchObject({ status: 'shown' });
      expect(approvals.listByRun('run-1')[0]).toMatchObject({
        toolName: 'propose_team',
        input: { mode: 'replace', reason: 'The user asked for it.' },
      });
      expect((await store.get('team')).team).toEqual(TEAM);

      approvals.resolve('run-1', standingCard('run-1'), true);

      const { message } = await verdictAfterPress();
      expect(message).toContain("Approved — saved as 'team'");
      expect((await store.get('team')).team).toEqual(FASTER);
      const backups = await readdir(join(dir, TEAM_BACKUP_DIR));
      await expect(
        readFile(join(dir, TEAM_BACKUP_DIR, backups[0]!), 'utf8'),
      ).resolves.toBe(before);
    });

    it("logs an approved change with its versions, why, the user's note and the items its reason names", async () => {
      await store.create(TEAM, 'team');
      runs.edits.set('run-1', 'team');
      const before = teamVersionOf((await store.get('team')).team);
      await service.proposeChange('run-1', {
        slug: 'team',
        edits: TO_SONNET,
        summary: 'Reviewer on sonnet',
        reason: 'Carries out W-2 and W-3: reviews took most of each run.',
      });

      approvals.resolve('run-1', standingCard('run-1'), true, 'try it');
      await verdictAfterPress();

      const backups = await readdir(join(dir, TEAM_BACKUP_DIR));
      expect(logged).toEqual([
        {
          slug: 'team',
          projectId: null,
          teamChild: null,
          changedAt: expect.any(Date),
          source: 'builder',
          fromVersion: before,
          toVersion: teamVersionOf((await store.get('team')).team),
          summary: 'Reviewer on sonnet',
          reason: 'Carries out W-2 and W-3: reviews took most of each run.',
          userNote: 'try it',
          recommendationIds: ['W-2', 'W-3'],
          chatRunId: 'run-1',
          cardSeq: null,
          backup: `${TEAM_BACKUP_DIR}/${backups[0]}`,
        },
      ]);
      expect(logged[0]!.toVersion).not.toBe(before);
    });

    it('saves nothing on Approve when the team editor changed the file after the card went up', async () => {
      await store.create(TEAM, 'team');
      await service.proposeChange('run-1', { slug: 'team', edits: TO_SONNET });
      await store.save('team', {
        ...TEAM,
        description: 'edited in the team editor',
      });

      approvals.resolve('run-1', standingCard('run-1'), true);

      const { outcome } = await verdictAfterPress();
      expect(outcome).toEqual({ kind: 'not-saved', cause: 'changed' });
      expect((await store.get('team')).team).toEqual({
        ...TEAM,
        description: 'edited in the team editor',
      });
    });
  });

  describe('the recommendation ids a card carries', () => {
    const CARD_SEQ = 7;
    const MOVE: TeamEdit[] = [
      { path: 'members/reviewer/model', value: 'sonnet' },
    ];
    const PROJECT = {
      projectId: 'p1',
      blocks: [
        { id: 'repo' },
        { id: 'local' },
        { id: 'visuals', title: 'Visuals', text: 'Attach screenshots.' },
      ],
      baseRevision: 2,
    };
    const OVERLAY = {
      members: { coder: { settings: { approval: 'auto' as const } } },
    };

    const cardItem = (
      id: string,
      target: string,
      location: string,
      kind: string,
      extra: Record<string, unknown> = {},
    ) => ({
      id,
      target,
      territory: 'process',
      kind,
      location,
      title: `Item ${id}`,
      change: 'the change',
      evidence: [{ seq: 4, quote: 'waited' }],
      rootCause: 'serial calls',
      impact: { minutesSaved: 5, basis: 'critical path', confidence: 4 },
      risk: { level: 'low', note: 'none' },
      ...extra,
    });

    function setCard(items: ReturnType<typeof cardItem>[]): void {
      cardRows.set(
        'run-1',
        new Map([
          [
            CARD_SEQ,
            {
              kind: 'recommendations',
              payload: JSON.stringify({
                sourceRunId: 'source',
                sourceKind: 'team',
                timing: null,
                hotspots: [],
                items,
              }),
            },
          ],
        ]),
      );
    }

    function setApply(ids: string[]): void {
      applyRows.set('run-1', [
        JSON.stringify({ apply: { cardSeq: CARD_SEQ, ids } }),
      ]);
    }

    beforeEach(async () => {
      await store.create(TEAM, 'team');
      runs.edits.set('run-1', 'team');
      setCard([
        cardItem('W-2', 'team', 'reviewer', 'parallelize'),
        cardItem('W-3', 'team', 'coder', 'parallelize'),
        cardItem('P-1', 'project', 'p1', 'update'),
        cardItem('O-1', 'overlay', 'p1', 'update'),
        cardItem('R-1', 'repo', 'AGENTS.md:1', 'check'),
      ]);
      setApply(['W-2', 'P-1', 'O-1']);
    });

    it("logs a project's items on the project's origin and the team's on the change log, on approval", async () => {
      const update = vi.spyOn(projectsFake, 'update');

      await service.proposeChange('run-1', {
        slug: 'team',
        edits: MOVE,
        project: PROJECT,
        summary: 'Visuals move to Geniro',
        reason: 'asked',
        recommendationIds: ['W-2', 'P-1'],
      });
      approvals.resolve('run-1', standingCard('run-1'), true, 'go');
      await verdictAfterPress();

      expect(update).toHaveBeenCalledWith('p1', expect.anything(), {
        source: 'analysis',
        recommendationIds: ['P-1'],
        chatRunId: 'run-1',
        cardSeq: CARD_SEQ,
      });
      expect(logged).toEqual([
        expect.objectContaining({
          slug: 'team',
          recommendationIds: ['W-2'],
          cardSeq: CARD_SEQ,
          chatRunId: 'run-1',
          userNote: 'go',
        }),
      ]);
    });

    it('raises one card carrying both halves of a rule moving into a project', async () => {
      setCard([
        cardItem('W-2', 'team', 'reviewer', 'parallelize'),
        cardItem('P-1', 'project', 'p1', 'update', {
          movesWith: 'W-2',
          change: 'Attach  screenshots.',
        }),
      ]);

      await expect(
        service.proposeChange('run-1', {
          slug: 'team',
          edits: MOVE,
          project: PROJECT,
          summary: 'The acme rule moves to its project',
          reason: 'asked',
          recommendationIds: ['W-2', 'P-1'],
        }),
      ).resolves.not.toMatchObject({ status: 'refused' });
      expect(approvals.listByRun('run-1')).toHaveLength(1);
    });

    it('raises no card for both halves of a move when what it writes to the project lacks the rule', async () => {
      setCard([
        cardItem('W-2', 'team', 'reviewer', 'parallelize'),
        cardItem('P-1', 'project', 'p1', 'update', {
          movesWith: 'W-2',
          change: 'Run the acme checks before a push.',
        }),
      ]);

      const refused = await service.proposeChange('run-1', {
        slug: 'team',
        edits: MOVE,
        project: PROJECT,
        summary: 'The acme rule moves to its project',
        reason: 'asked',
        recommendationIds: ['W-2', 'P-1'],
      });

      expect(refused).toMatchObject({
        status: 'refused',
        code: 'MOVE_RULE_TEXT_MISSING',
      });
      expect(JSON.stringify(refused)).toContain(
        "what this card writes to the project's instructions does not hold P-1's",
      );
      expect(approvals.listByRun('run-1')).toEqual([]);
    });

    it("keeps a project's origin a chat's, with no card, when the change names no recommendation", async () => {
      const update = vi.spyOn(projectsFake, 'update');

      await service.proposeChange('run-1', {
        slug: 'team',
        edits: MOVE,
        project: PROJECT,
        summary: 'Visuals move to Geniro',
        reason: 'asked',
      });
      approvals.resolve('run-1', standingCard('run-1'), true);
      await verdictAfterPress();

      expect(update).toHaveBeenCalledWith('p1', expect.anything(), {
        source: 'chat',
        recommendationIds: [],
        chatRunId: 'run-1',
        cardSeq: null,
      });
    });

    it("logs an overlay's O- items on the overlay's change record, on approval", async () => {
      await service.proposeOverlay('run-1', {
        projectId: 'p1',
        overlay: OVERLAY,
        summary: 'Coder unattended',
        reason: 'asked',
        recommendationIds: ['O-1'],
      });
      approvals.resolve('run-1', standingCard('run-1'), true);
      await verdictAfterPress();

      expect(logged).toEqual([
        expect.objectContaining({
          projectId: 'p1',
          recommendationIds: ['O-1'],
          cardSeq: CARD_SEQ,
          chatRunId: 'run-1',
        }),
      ]);
    });

    it.each([
      [
        'nothing has been applied in the chat',
        'NOT_APPLIED',
        () => applyRows.set('run-1', []),
        { recommendationIds: ['W-2'] },
      ],
      [
        'an id the newest Apply did not take',
        'NOT_SELECTED',
        () => undefined,
        { recommendationIds: ['W-3'] },
      ],
      [
        'an id only a newer keep as report names',
        'NOT_SELECTED',
        () =>
          applyRows.set('run-1', [
            JSON.stringify({
              apply: { cardSeq: CARD_SEQ, ids: ['W-2', 'P-1', 'O-1'] },
            }),
            JSON.stringify({
              apply: {
                cardSeq: CARD_SEQ + 1,
                ids: ['W-2', 'W-3', 'P-1', 'O-1'],
                action: 'report',
              },
            }),
          ]),
        { recommendationIds: ['W-3'] },
      ],
      [
        'a repo id, which no team card carries',
        'NOT_ON_THIS_CARD',
        () => undefined,
        { recommendationIds: ['R-1'] },
      ],
      [
        'a project id on a card with no project half',
        'NOT_ON_THIS_CARD',
        () => undefined,
        { recommendationIds: ['P-1'] },
      ],
      [
        'a project id filed about another project',
        'OTHER_PROJECT',
        () =>
          setCard([
            cardItem('W-2', 'team', 'reviewer', 'parallelize'),
            cardItem('P-1', 'project', 'p-other', 'update'),
          ]),
        { recommendationIds: ['P-1'], project: PROJECT },
      ],
      [
        'a rule moving into a project with its team half left off the card',
        'MOVE_SPLIT',
        () =>
          setCard([
            cardItem('W-2', 'team', 'reviewer', 'parallelize'),
            cardItem('P-1', 'project', 'p1', 'update', { movesWith: 'W-2' }),
          ]),
        { recommendationIds: ['P-1'], project: PROJECT },
      ],
      [
        'a rule leaving the team with its project half left off the card',
        'MOVE_RULE_FIRST',
        () =>
          setCard([
            cardItem('W-2', 'team', 'reviewer', 'parallelize'),
            cardItem('P-1', 'project', 'p1', 'update', { movesWith: 'W-2' }),
          ]),
        { recommendationIds: ['W-2'] },
      ],
      [
        'a move whose document is not marked',
        'MOVE_DOCUMENT_FIRST',
        () =>
          setCard([
            cardItem('W-2', 'team', 'reviewer', 'parallelize'),
            cardItem('K-1', 'knowledge', 'new', 'add', { movesWith: 'W-2' }),
          ]),
        { recommendationIds: ['W-2'], project: PROJECT },
      ],
    ])(
      'refuses a change when %s, raising no card',
      async (_why, code, arrange, names) => {
        arrange();

        expect(
          await service.proposeChange('run-1', {
            slug: 'team',
            edits: MOVE,
            summary: 'Reviewer on sonnet',
            reason: 'asked',
            ...names,
          }),
        ).toMatchObject({ status: 'refused', code });
        expect(approvals.listByRun('run-1')).toEqual([]);
      },
    );
  });

  describe('the card', () => {
    it('names every agent that runs tools without asking, pool members included', async () => {
      const pooled = withMember(TEAM, 'coder', {
        name: 'Coder',
        pool: [{ agent: 'codex' }, { agent: 'claude', approval: 'auto' }],
      });

      await expect(proposed({ team: pooled })).resolves.toMatchObject({
        autoAgents: ['Coder (coder) — pool member 3', 'reviewer'],
      });
    });

    it('tells the agent why a model cannot run, so it can choose another', async () => {
      assertRunnable.mockRejectedValueOnce(
        new Error(
          'Cannot use Ollama model qwen: This model does not support tool calling.',
        ),
      );

      await expect(service.prepare({ team: TEAM })).resolves.toEqual({
        ok: false,
        code: 'MODEL_UNAVAILABLE',
        message:
          'Cannot use Ollama model qwen: This model does not support tool calling.',
      });
    });

    it("refuses a team-rule break with the rule's own code", async () => {
      const prepared = await service.prepare({
        team: {
          ...TEAM,
          triggers: [{ kind: 'first-message', member: 'ghost' }],
        },
      });

      expect(prepared).toMatchObject({
        ok: false,
        code: 'TEAM_TRIGGER_UNKNOWN',
      });
      expect(assertRunnable).not.toHaveBeenCalled();
    });

    it('refuses a check that failed with no error at all', async () => {
      assertRunnable.mockRejectedValueOnce('boom');

      await expect(service.prepare({ team: TEAM })).resolves.toEqual({
        ok: false,
        code: 'NOT_RUNNABLE',
        message: 'the check could not be completed',
      });
    });

    it('still answers the agent when undoing a half-raised card fails too', async () => {
      runs.failWrite = (value) => value !== null;
      chats.retireOwnedCard.mockRejectedValueOnce(new Error('SQLITE_FULL'));

      await expect(
        service.propose('run-1', { team: TEAM }),
      ).resolves.toMatchObject({ status: 'refused', code: 'CARD_NOT_SHOWN' });
    });

    it('reports an unreadable file as not written, never as deleted', async () => {
      await store.create(TEAM, 'team');
      await service.propose('run-1', { team: FASTER, replaces: 'team' });
      await chmod(store.locate('team').path, 0o000);

      approvals.resolve('run-1', standingCard('run-1'), true);

      const { message } = await verdictAfterPress();
      await chmod(store.locate('team').path, 0o644);
      expect(message).toContain('Not saved — the file could not be written');
    });

    it('refuses an unreadable library file without passing its error to the agent', async () => {
      vi.spyOn(store, 'get').mockRejectedValueOnce(
        new Error("EACCES: open '/Users/me/geniro/team.team.yaml'"),
      );

      await expect(
        service.prepare({ team: TEAM, replaces: 'team' }),
      ).resolves.toEqual({
        ok: false,
        code: 'TEAM_NOT_FOUND',
        message: 'the check could not be completed',
      });
    });

    it('does not write off a card the user pressed while a newer proposal was being raised', async () => {
      await service.propose('run-1', { team: TEAM });
      const first = standingCard('run-1');
      let release!: () => void;
      runs.holdClear = new Promise((resolve) => {
        release = resolve;
      });

      approvals.resolve('run-1', first, true);
      await service.propose('run-1', { team: FASTER });
      release();
      await verdictAfterPress();

      expect(chats.retireOwnedCard).not.toHaveBeenCalledWith(
        'run-1',
        first,
        'propose_team',
      );
    });

    it('tracks the old card again when retiring it fails before its row is written', async () => {
      await service.propose('run-1', { team: TEAM });
      const first = standingCard('run-1');
      chats.retireOwnedCard.mockImplementationOnce(
        (runId: string, requestId: string) => {
          approvals.abandon(runId, requestId);
          return Promise.reject(new Error('SQLITE_FULL'));
        },
      );

      await expect(
        service.propose('run-1', { team: FASTER }),
      ).resolves.toMatchObject({ status: 'refused', code: 'CARD_NOT_SHOWN' });
      expect(standingCard('run-1')).toBe(first);
      expect(JSON.parse(runs.column.get('run-1')!).requestId).toBe(first);
    });

    it('puts no card of a run copied from another profile back at boot, and leaves its column as copied', async () => {
      await service.propose('run-1', { team: TEAM });
      const copied = runs.column.get('run-1');
      approvals.sweepDeferred('run-1');

      await build(undefined, undefined, profileOwning('own')).rehydrate();

      expect(approvals.listByRun('run-1')).toEqual([]);
      expect(runs.column.get('run-1')).toBe(copied);
    });

    it('drops, rather than re-arms, a card the transcript already closed', async () => {
      await service.propose('run-1', { team: TEAM });
      const first = standingCard('run-1');
      approvals.sweepDeferred('run-1');
      closedCards.set('run-1', [first]);

      await service.rehydrate();

      expect(approvals.listByRun('run-1')).toEqual([]);
      expect(runs.column.get('run-1')).toBeNull();
    });

    it('rehydrates the other runs when one of them fails', async () => {
      await service.propose('run-1', { team: TEAM });
      await service.propose('run-2', { team: TEAM });
      const second = standingCard('run-2');
      approvals.sweepDeferred('run-1');
      approvals.sweepDeferred('run-2');
      chats.trackOwnedCard.mockImplementationOnce(() => {
        throw new Error('boom');
      });

      await service.rehydrate();

      expect(standingCard('run-2')).toBe(second);
    });

    it('raises the card of a script call under that call’s origin, and one outside a script under none', async () => {
      await service.propose('run-1', { team: TEAM }, { scriptCallId: 'x1#7' });
      await service.propose('run-2', { team: TEAM });

      const calls = vi.mocked(chats.raiseOwnedCard).mock.calls;
      expect(calls.map((call) => call[4])).toEqual([
        { scriptCallId: 'x1#7' },
        undefined,
      ]);
    });

    it('raises a valid proposal on a card that stands durably, and an invalid one on none', async () => {
      await expect(
        service.propose('run-1', { team: { name: 'x' } }),
      ).resolves.toMatchObject({ status: 'refused', code: 'INVALID_TEAM' });
      expect(chats.raiseOwnedCard).not.toHaveBeenCalled();

      const shown = await service.propose('run-1', { team: TEAM });

      expect(shown).toMatchObject({
        status: 'shown',
        proposal: { mode: 'create', slug: 'review-team' },
      });
      const requestId = standingCard('run-1');
      expect(chats.raiseOwnedCard).toHaveBeenCalledWith(
        'run-1',
        requestId,
        {
          toolName: 'propose_team',
          input: shown.status === 'shown' ? shown.proposal : null,
        },
        expect.any(Function),
        undefined,
      );
      expect(JSON.parse(runs.column.get('run-1')!)).toMatchObject({
        requestId,
        proposal: { slug: 'review-team' },
      });
      await expect(readdir(dir)).resolves.toEqual([]);
    });

    it('retires the standing card when a newer proposal arrives', async () => {
      await service.propose('run-1', { team: TEAM });
      const first = standingCard('run-1');

      await service.propose('run-1', { team: FASTER });

      expect(chats.retireOwnedCard).toHaveBeenCalledWith(
        'run-1',
        first,
        'propose_team',
      );
      const second = standingCard('run-1');
      expect(second).not.toBe(first);
      expect(JSON.parse(runs.column.get('run-1')!).requestId).toBe(second);
    });

    it('keeps one card standing when two proposals arrive in the same tick', async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      assertRunnable.mockImplementation((team: Team) =>
        gate.then(() => ({ team, dropped: [] })),
      );
      const both = Promise.all([
        service.propose('run-1', { team: TEAM }),
        service.propose('run-1', { team: FASTER }),
      ]);
      await vi.waitFor(() => expect(assertRunnable).toHaveBeenCalledTimes(1));
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      // The second waits for the first to stand, rather than both reading the
      // run before either has written its card.
      expect(assertRunnable).toHaveBeenCalledTimes(1);
      release();
      await both;

      const standing = standingCard('run-1');
      expect(JSON.parse(runs.column.get('run-1')!).requestId).toBe(standing);
      expect(chats.retireOwnedCard).toHaveBeenCalledTimes(1);
    });

    it('clears the card before writing, saves once however often it is pressed, and tells the agent', async () => {
      await service.propose('run-1', { team: TEAM });
      const requestId = standingCard('run-1');
      const path = store.locate('review-team').path;
      let fileAtClear: string | null = 'unread';
      runs.onWrite = (value) => {
        if (value === null) {
          fileAtClear = readFileSyncOrNull(path);
        }
      };

      expect(approvals.resolve('run-1', requestId, true)).toBe(true);
      expect(approvals.resolve('run-1', requestId, true)).toBe(false);

      await expect(verdictAfterPress()).resolves.toEqual({
        allow: true,
        message: "(Approved — saved as 'review-team' in the team library.)",
        answer: undefined,
        outcome: { kind: 'saved', slug: 'review-team' },
      });
      expect(fileAtClear).toBeNull();
      expect(runs.column.get('run-1')).toBeNull();
      expect((await store.get('review-team')).team).toEqual(TEAM);
      expect((await store.list()).map((w) => w.slug)).toEqual(['review-team']);
      expect(chats.deliverOwnedCardVerdict).toHaveBeenCalledTimes(1);
    });

    it('carries the decline note to the verdict and the next message, and writes nothing', async () => {
      await service.propose('run-1', { team: TEAM });
      const requestId = standingCard('run-1');

      approvals.resolve('run-1', requestId, false, 'only one reviewer');

      await expect(verdictAfterPress()).resolves.toEqual({
        allow: false,
        message:
          "(Declined — nothing was saved. The user's note: only one reviewer)",
        answer: 'only one reviewer',
        outcome: undefined,
      });
      expect(runs.column.get('run-1')).toBeNull();
      await expect(readdir(dir)).resolves.toEqual([]);
    });

    it('tells the agent nothing was saved when the file changed after the proposal', async () => {
      await store.create(TEAM, 'team');
      await service.propose('run-1', { team: FASTER, replaces: 'team' });
      await store.save('team', { ...TEAM, description: 'edited meanwhile' });

      approvals.resolve('run-1', standingCard('run-1'), true);

      const { message, outcome } = await verdictAfterPress();
      expect(message).toContain(
        "Not saved — the team 'team' changed after you proposed replacing it",
      );
      expect(outcome).toEqual({ kind: 'not-saved', cause: 'changed' });
      expect((await store.get('team')).team.description).toBe(
        'edited meanwhile',
      );
    });

    it('records on the verdict why an approval wrote nothing: the slug was taken, or the file deleted', async () => {
      await service.propose('run-1', { team: TEAM });
      await store.create(FASTER, 'review-team');
      approvals.resolve('run-1', standingCard('run-1'), true);
      expect((await verdictAfterPress()).outcome).toEqual({
        kind: 'not-saved',
        cause: 'exists',
      });

      await store.create(TEAM, 'team');
      await service.propose('run-2', { team: FASTER, replaces: 'team' });
      await store.delete('team');
      approvals.resolve('run-2', standingCard('run-2'), true);
      await vi.waitFor(() =>
        expect(chats.deliverOwnedCardVerdict).toHaveBeenCalledTimes(2),
      );
      expect((await verdictAfterPress()).outcome).toEqual({
        kind: 'not-saved',
        cause: 'gone',
      });
    });

    it("logs a team another chat created as new, reading no item ids from a chat that is not the team's builder", async () => {
      await service.propose('run-1', {
        team: TEAM,
        summary: 'Two agents',
        reason: 'Like W-1 of the old team.',
      });

      approvals.resolve('run-1', standingCard('run-1'), true);
      await verdictAfterPress();

      expect(logged).toEqual([
        expect.objectContaining({
          slug: 'review-team',
          source: 'chat',
          fromVersion: null,
          toVersion: teamVersionOf(TEAM),
          recommendationIds: [],
          chatRunId: 'run-1',
          backup: null,
        }),
      ]);
    });

    it('logs nothing when the card was declined or the approval wrote nothing', async () => {
      await service.propose('run-1', { team: TEAM });
      approvals.resolve('run-1', standingCard('run-1'), false, 'no');
      await verdictAfterPress();
      await store.create(TEAM, 'team');
      await service.propose('run-2', { team: FASTER, replaces: 'team' });
      await store.save('team', { ...TEAM, description: 'edited meanwhile' });
      approvals.resolve('run-2', standingCard('run-2'), true);
      await vi.waitFor(() =>
        expect(chats.deliverOwnedCardVerdict).toHaveBeenCalledTimes(2),
      );

      expect(logged).toEqual([]);
    });

    it('passes the note typed on Approve to the agent', async () => {
      await service.propose('run-1', { team: TEAM });
      approvals.resolve('run-1', standingCard('run-1'), true, 'rename it');

      await expect(verdictAfterPress()).resolves.toMatchObject({
        allow: true,
        message:
          "(Approved — saved as 'review-team' in the team library. The user's note: rename it)",
        answer: 'rename it',
      });
    });

    it('writes nothing on Approve when the card could not be closed', async () => {
      await service.propose('run-1', { team: TEAM });
      runs.failWrite = (value) => value === null;

      approvals.resolve('run-1', standingCard('run-1'), true);

      const { message, outcome } = await verdictAfterPress();
      expect(message).toBe(
        '(Not saved — the card could not be closed, so nothing was written. Read the library again with read_teams before proposing again.)',
      );
      expect(outcome).toEqual({ kind: 'not-saved', cause: 'not-closed' });
      await expect(readdir(dir)).resolves.toEqual([]);
    });

    it('tells the agent the file could not be written when the save throws', async () => {
      await service.propose('run-1', { team: TEAM });
      vi.spyOn(store, 'create').mockRejectedValueOnce(
        new Error('EACCES: /Users/someone/Library/geniro/teams'),
      );

      approvals.resolve('run-1', standingCard('run-1'), true);

      const { message, outcome } = await verdictAfterPress();
      expect(message).toContain('Not saved — the file could not be written');
      expect(message).not.toContain('/Users/');
      expect(outcome).toEqual({ kind: 'not-saved', cause: 'write-failed' });
    });

    it('refuses without a path, and leaves the standing card, when the card cannot be written', async () => {
      await service.propose('run-1', { team: TEAM });
      const first = standingCard('run-1');
      chats.raiseOwnedCard.mockRejectedValueOnce(
        new Error('SQLITE_FULL: /private/geniro.db'),
      );

      await expect(service.propose('run-1', { team: FASTER })).resolves.toEqual(
        {
          status: 'refused',
          code: 'CARD_NOT_SHOWN',
          message: 'the proposal card could not be written',
          failure: 'internal',
        },
      );
      // The old card was retired before the raise failed, so its pointer goes
      // with it rather than coming back at boot as a live card.
      expect(chats.retireOwnedCard).toHaveBeenCalledWith(
        'run-1',
        first,
        'propose_team',
      );
      expect(runs.column.get('run-1')).toBeNull();
    });

    it('takes a raised card down again when its column cannot be written', async () => {
      runs.failWrite = (value) => value !== null;

      await expect(
        service.propose('run-1', { team: TEAM }),
      ).resolves.toMatchObject({ status: 'refused', code: 'CARD_NOT_SHOWN' });
      expect(approvals.listByRun('run-1')).toEqual([]);
      expect(chats.retireOwnedCard).toHaveBeenCalledTimes(1);
    });

    it('takes the card down when the chat was archived while it was raised', async () => {
      chats.isArchived.mockResolvedValueOnce(true);

      await expect(
        service.propose('run-1', { team: TEAM }),
      ).resolves.toMatchObject({ status: 'refused', code: 'CARD_NOT_SHOWN' });
      expect(approvals.listByRun('run-1')).toEqual([]);
      expect(runs.column.get('run-1')).toBeNull();
      expect(chats.retireOwnedCard).toHaveBeenCalledTimes(1);
    });

    it('keeps booting when the standing proposals cannot be read', async () => {
      vi.spyOn(runs, 'listRunsWithPendingTeamProposal').mockRejectedValueOnce(
        new Error('no such table'),
      );
      await expect(service.rehydrate()).resolves.toBeUndefined();
    });

    it('rehydrates a standing proposal after a restart and clears an unparseable column', async () => {
      await service.propose('run-1', { team: TEAM });
      const requestId = standingCard('run-1');
      approvals.sweepDeferred('run-1');
      runs.column.set('run-2', '{"requestId":"x"}');
      runs.column.set('run-3', 'not json');

      await service.rehydrate();

      expect(standingCard('run-1')).toBe(requestId);
      expect(approvals.listByRun('run-2')).toEqual([]);
      expect(runs.column.get('run-2')).toBeNull();
      expect(runs.column.get('run-3')).toBeNull();
      // A card whose proposal no longer reads is closed, not left live.
      expect(chats.retireOwnedCard.mock.calls).toEqual([
        ['run-2', 'x', 'propose_team'],
      ]);
      approvals.resolve('run-1', requestId, true);
      expect((await verdictAfterPress()).allow).toBe(true);
      expect((await store.get('review-team')).team).toEqual(TEAM);
    });

    it('rehydrates a card raised before the rename, which holds its team under `workflow`', async () => {
      await service.propose('run-1', { team: TEAM });
      const requestId = standingCard('run-1');
      approvals.sweepDeferred('run-1');
      const stored = JSON.parse(runs.column.get('run-1')!) as {
        proposal: Record<string, unknown>;
      };
      const { team, ...proposal } = stored.proposal;
      runs.column.set(
        'run-1',
        JSON.stringify({
          ...stored,
          proposal: { ...proposal, workflow: team },
        }),
      );

      await service.rehydrate();

      expect(standingCard('run-1')).toBe(requestId);
      approvals.resolve('run-1', requestId, true);
      expect((await verdictAfterPress()).allow).toBe(true);
      expect((await store.get('review-team')).team).toEqual(TEAM);
    });
  });

  describe('a builder chat carrying out W- items that hold their own edits', () => {
    const CARD_SEQ = 7;
    const EDIT: TeamEdit = {
      path: 'members/reviewer/model',
      value: 'sonnet',
    };
    const OPTION_EDIT = (value: string): TeamEdit => ({
      path: 'members/reviewer/model',
      value,
    });

    const cardItem = (id: string, extra: Record<string, unknown>) => ({
      id,
      target: 'team',
      territory: 'process',
      kind: 'update',
      location: 'reviewer',
      title: `Item ${id}`,
      change: 'in words',
      evidence: [],
      rootCause: 'the text repeats',
      impact: { minutesSaved: 0, basis: 'the text', confidence: 3 },
      risk: { level: 'low', note: 'none' },
      ...extra,
    });

    async function filed(
      items: Record<string, unknown>[],
      choices: Record<string, string> = {},
    ): Promise<void> {
      const stored = await store.create(TEAM, 'team');
      runs.edits.set('run-1', 'team');
      cardRows.set(
        'run-1',
        new Map([
          [
            CARD_SEQ,
            {
              kind: 'recommendations',
              payload: JSON.stringify({
                sourceRunId: 'source',
                sourceKind: 'team',
                timing: null,
                hotspots: [],
                items,
                team: { slug: 'team', hash: stored.hash },
              }),
            },
          ],
        ]),
      );
      applyRows.set('run-1', [
        JSON.stringify({
          apply: {
            cardSeq: CARD_SEQ,
            ids: items.map((item) => item.id),
            ...(Object.keys(choices).length === 0 ? {} : { choices }),
          },
        }),
      ]);
    }

    const propose = (ids: string[], edits: TeamEdit[] = []) =>
      service.proposeChange('run-1', {
        slug: 'team',
        edits,
        summary: 'Reviewer on sonnet',
        reason: 'applied from the card',
        recommendationIds: ids,
      });

    const changes = (value: string) => [
      { path: 'members/reviewer/model', before: null, after: value },
    ];

    it("cards the team with the items' own edits made, saving it on Approve", async () => {
      await filed([
        cardItem('W-1', { edits: [EDIT], changes: changes('sonnet') }),
      ]);

      const outcome = await propose(['W-1']);

      expect(outcome.status).toBe('shown');
      approvals.resolve('run-1', standingCard('run-1'), true);
      await verdictAfterPress();
      expect((await store.get('team')).team).toEqual(FASTER);
      expect(logged[0]).toMatchObject({ recommendationIds: ['W-1'] });
    });

    it('writes only the option picked for a contradiction', async () => {
      await filed(
        [
          cardItem('W-1', {
            finding: 'contradiction',
            options: ['a', 'b'].map((id) => ({
              id,
              label: id,
              consequence: 'c',
              edits: [OPTION_EDIT(`model-${id}`)],
              changes: changes(`model-${id}`),
            })),
          }),
        ],
        { 'W-1': 'b' },
      );

      await propose(['W-1']);
      approvals.resolve('run-1', standingCard('run-1'), true);
      await verdictAfterPress();

      expect((await store.get('team')).team.members[1]).toMatchObject({
        model: 'model-b',
      });
    });

    it('refuses edits sent for items that carry their own', async () => {
      await filed([
        cardItem('W-1', { edits: [EDIT], changes: changes('sonnet') }),
      ]);

      const outcome = await propose(['W-1'], [EDIT]);

      expect(outcome).toMatchObject({
        status: 'refused',
        code: 'EDITS_ON_CARD',
      });
      expect(approvals.listByRun('run-1')).toEqual([]);
    });

    it('refuses an item whose text changed after the card was filed', async () => {
      await filed([
        cardItem('W-1', { edits: [EDIT], changes: changes('sonnet') }),
      ]);
      await store.save('team', withMember(TEAM, 'reviewer', { model: 'opus' }));

      const outcome = await propose(['W-1']);

      expect(outcome).toMatchObject({
        status: 'refused',
        code: 'CHANGED_UNDER_CARD',
      });
      expect(approvals.listByRun('run-1')).toEqual([]);
    });

    it('cards the change over a library that moved elsewhere', async () => {
      await filed([
        cardItem('W-1', { edits: [EDIT], changes: changes('sonnet') }),
      ]);
      await store.save('team', { ...TEAM, description: 'edited meanwhile' });

      expect((await propose(['W-1'])).status).toBe('shown');
      approvals.resolve('run-1', standingCard('run-1'), true);
      await verdictAfterPress();

      expect((await store.get('team')).team).toEqual({
        ...FASTER,
        description: 'edited meanwhile',
      });
    });
  });
});

function readFileSyncOrNull(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}
