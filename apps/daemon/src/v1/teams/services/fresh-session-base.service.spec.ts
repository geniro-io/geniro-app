import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { freshVocabularyStore } from '../../agents/adapters/__tests__/fresh-vocabulary-store';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import { CursorAcpAdapter } from '../../agents/adapters/cursor-acp/cursor-acp.adapter';
import type { MemberTurnReading } from '../../agents/chat.types';
import type { ItemDao } from '../../agents/dao/item.dao';
import type { RunDao } from '../../agents/dao/run.dao';
import type { SessionContextReadingDao } from '../../agents/dao/session-context-reading.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { McpHarvestStore } from '../../agents/services/mcp-harvest.store';
import type { ProjectScopeService } from '../../projects/services/project-scope.service';
import type { SessionContextReading } from '../../runs/entity/session-context-reading.entity';
import { member, teamOf } from '../__tests__/team-builders';
import { FreshSessionBaseService } from './fresh-session-base.service';
import type { InstructionSizesService } from './instruction-sizes.service';

const HARVESTED_AT = Date.UTC(2026, 10, 23, 9, 30);

describe('FreshSessionBaseService', () => {
  let repo: string;
  let harvested: unknown[];
  let readFor: string[][];

  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), 'geniro-fresh-base-'));
    await mkdir(join(repo, '.git'));
    await writeFile(join(repo, 'CLAUDE.md'), 'x'.repeat(400));
    harvested = [];
    readFor = [];
  });

  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  function serviceOver(
    readings: MemberTurnReading[],
    projectOfRun?: (run: { projectId: string | null }) => Promise<unknown>,
    stored: SessionContextReading[] = [],
  ): FreshSessionBaseService {
    const runs = [
      {
        id: 'r-geniro',
        cwd: repo,
        projectId: 'p1',
        projectSource: 'folder',
        taskId: null,
      },
      {
        id: 'r-loose',
        cwd: '/tmp/scratch-folder',
        projectId: null,
        projectSource: 'none',
        taskId: null,
      },
    ];
    return new FreshSessionBaseService(
      { newestTeamRuns: () => Promise.resolve(runs) } as unknown as RunDao,
      {
        memberTurnReadings: (runIds: readonly string[]) => {
          readFor.push([...runIds]);
          return Promise.resolve(
            readings.filter((row) => runIds.includes(row.runId)),
          );
        },
      } as unknown as ItemDao,
      new AgentAdapterRegistry([
        new ClaudeAdapter(),
        new CursorAcpAdapter({ vocabularyStore: freshVocabularyStore() }),
      ]),
      {
        getStaleReading: (
          agent: string,
          cwd: string,
          configDir: string | null,
        ) => {
          harvested.push([agent, cwd, configDir]);
          return agent === 'claude'
            ? {
                servers: [{ name: 'codegraph' }, { name: 'blender' }],
                harvestedAt: HARVESTED_AT,
              }
            : null;
        },
      } as unknown as McpHarvestStore,
      {
        projectOfRun:
          projectOfRun ??
          ((run: { projectId: string | null }) =>
            Promise.resolve(
              run.projectId === null
                ? null
                : { id: run.projectId, name: 'Geniro' },
            )),
      } as unknown as ProjectScopeService,
      {
        measure: () => ({
          members: [
            { memberId: 'manager', approxTokens: 36_000 },
            { memberId: 'handyman', approxTokens: 18_000 },
            { memberId: 'reviewer', approxTokens: 12_000 },
          ],
        }),
      } as unknown as InstructionSizesService,
      {
        listOfRuns: (runIds: readonly string[]) =>
          Promise.resolve(
            stored
              .filter((row) => runIds.includes(row.runId))
              .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
          ),
      } as unknown as SessionContextReadingDao,
    );
  }

  const TEAM = teamOf([
    member('manager', { configDir: '/profiles/price-field' }),
    member('handyman', { agent: 'cursor-agent' }),
    member('reviewer'),
  ]);

  function start(
    runId: string,
    fields: Partial<MemberTurnReading>,
  ): MemberTurnReading {
    return {
      runId,
      seq: 1,
      kind: 'turn_complete',
      memberId: 'manager',
      createdAt: new Date(Date.UTC(2026, 10, 22)),
      sessionId: `${runId}-${fields.memberId ?? 'manager'}`,
      contextTokens: 144_982,
      firstRequestContextTokens: null,
      firstRequestFromStream: true,
      numTurns: 1,
      agent: 'claude',
      model: 'sonnet',
      poolMember: null,
      ...fields,
    };
  }

  it('takes the CLI, model and profile of a start whose row names none from the member as the team defines it', async () => {
    const answer = await serviceOver([
      start('r-geniro', { agent: null, model: null }),
    ]).measure({
      slug: 'dev-team',
      team: teamOf([
        member('manager', {
          model: 'opus',
          configDir: '/profiles/price-field',
        }),
      ]),
      settings: {},
    });

    expect(
      answer.members.find((entry) => entry.memberId === 'manager'),
    ).toMatchObject({
      agent: 'claude',
      model: 'opus',
      repoFilesUnavailableReason: null,
      mcpServersUnavailableReason: null,
    });
    expect(harvested).toEqual([['claude', repo, '/profiles/price-field']]);
  });

  it('splits a member’s base into Geniro’s block, the repository files and the CLI’s remainder', async () => {
    const answer = await serviceOver([start('r-geniro', {})]).measure({
      slug: 'dev-team',
      team: TEAM,
      settings: {},
    });

    const manager = answer.members.find(
      (entry) => entry.memberId === 'manager',
    );
    expect(manager).toMatchObject({
      project: { projectId: 'p1', name: 'Geniro' },
      starts: 1,
      baseTokens: 144_982,
      medianRequests: 1,
      teamBlockTokens: 36_000,
      teamBlockShare: 0.248,
      repoFiles: {
        root: repo,
        chars: 400,
        approxTokens: 100,
        share: 0.001,
        files: [expect.objectContaining({ path: join(repo, 'CLAUDE.md') })],
      },
      repoFilesUnavailableReason: null,
      cliRemainderTokens: 144_982 - 36_000 - 100,
      cliRemainderShare: 0.751,
      mcpServers: {
        harvestedAt: new Date(HARVESTED_AT).toISOString(),
        names: ['codegraph', 'blender'],
      },
      mcpServersUnavailableReason: null,
      teamBlockUnavailableReason: null,
      cliRemainderUnavailableReason: null,
    });
    expect(manager!.notMeasured.map((part) => part.part)).toEqual([
      'plugins',
      'skills',
      'builtInTools',
    ]);
    expect(harvested).toEqual([['claude', repo, '/profiles/price-field']]);
    expect(answer.runsRead).toBe(2);
  });

  function storedReading(
    fields: Partial<SessionContextReading>,
  ): SessionContextReading {
    return {
      runId: 'r-geniro',
      sessionId: 'r-geniro-manager',
      memberId: 'manager',
      poolMember: null,
      agent: 'claude',
      model: 'sonnet',
      createdAt: new Date(Date.UTC(2026, 10, 22, 10)),
      updatedAt: new Date(Date.UTC(2026, 10, 22, 10)),
      breakdown: JSON.stringify(BREAKDOWN),
      ...fields,
    } as SessionContextReading;
  }

  const BREAKDOWN = {
    categories: [
      {
        name: 'System prompt',
        tokens: 70_000,
        deferred: false,
        reserve: false,
      },
      { name: 'System tools', tokens: 47_071, deferred: false, reserve: false },
      { name: 'MCP tools', tokens: 7_929, deferred: false, reserve: false },
      {
        name: 'MCP tools (deferred)',
        tokens: 171_350,
        deferred: true,
        reserve: false,
      },
      {
        name: 'Autocompact buffer',
        tokens: 33_000,
        deferred: false,
        reserve: true,
      },
    ],
    totalTokens: 125_000,
    maxTokens: 1_000_000,
    model: 'claude-sonnet-5-5',
    autoCompactAtTokens: null,
    autoCompactEnabled: null,
    memoryFiles: [{ path: '/repo/AGENTS.md', kind: 'Project', tokens: 30_919 }],
    servers: [
      {
        name: 'geniro-r-geniro',
        tokens: 45_360,
        toolCount: 57,
        loadedToolCount: 7,
        loadedTokens: 7_929,
      },
      {
        name: 'claude_ai_Gmail',
        tokens: 29_566,
        toolCount: 31,
        loadedToolCount: 0,
        loadedTokens: 0,
      },
    ],
  };

  it('shows the CLI’s own breakdown of the newest stored session, each part placed by whether it is in the window, and reads the base off the first request', async () => {
    const answer = await serviceOver(
      [
        start('r-geniro', { firstRequestContextTokens: 139_000 }),
        start('r-geniro', {
          seq: 9,
          sessionId: 'r-geniro-manager',
          firstRequestContextTokens: 150_000,
        }),
      ],
      undefined,
      [
        storedReading({
          sessionId: 'r-geniro-manager-older',
          createdAt: new Date(Date.UTC(2026, 10, 21)),
          breakdown: JSON.stringify({ ...BREAKDOWN, totalTokens: 99_999 }),
        }),
        storedReading({
          memberId: 'reviewer',
          sessionId: 'r-geniro-reviewer',
          createdAt: new Date(Date.UTC(2026, 10, 23)),
        }),
        storedReading({
          poolMember: 2,
          sessionId: 'r-geniro-manager-2',
          createdAt: new Date(Date.UTC(2026, 10, 23)),
        }),
        storedReading({
          breakdown: '{not json',
          sessionId: 'r-geniro-broken',
          createdAt: new Date(Date.UTC(2026, 10, 23)),
        }),
        storedReading({}),
      ],
    ).measure({ slug: 'dev-team', team: TEAM, settings: {} });

    const manager = answer.members.find(
      (entry) => entry.memberId === 'manager',
    );
    expect(manager).toMatchObject({
      baseTokens: 139_000,
      baseSource: 'firstRequest',
      contextReading: {
        runId: 'r-geniro',
        measuredAt: new Date(Date.UTC(2026, 10, 22, 10)).toISOString(),
        firstRequestTokens: 139_000,
        cliTotalTokens: 125_000,
        firstRequestLessCliTotalTokens: 139_000 - 125_000,
        inWindow: [
          { name: 'System prompt', tokens: 70_000 },
          { name: 'System tools', tokens: 47_071 },
          { name: 'MCP tools', tokens: 7_929 },
        ],
        reserved: [{ name: 'Autocompact buffer', tokens: 33_000 }],
        onUse: [{ name: 'MCP tools (deferred)', tokens: 171_350 }],
        mcpServers: [
          {
            name: 'geniro-r-geniro',
            toolCount: 57,
            loadedToolCount: 7,
            inWindowTokens: 7_929,
            onUseTokens: 45_360 - 7_929,
          },
          {
            name: 'claude_ai_Gmail',
            toolCount: 31,
            loadedToolCount: 0,
            inWindowTokens: 0,
            onUseTokens: 29_566,
          },
        ],
      },
    });
    const reading = manager!.contextReading!;
    expect(reading.inWindow.reduce((sum, part) => sum + part.tokens, 0)).toBe(
      reading.cliTotalTokens,
    );
    expect(
      reading.mcpServers.reduce(
        (sum, server) => sum + (server.inWindowTokens ?? 0),
        0,
      ),
    ).toBe(reading.inWindow.find((part) => part.name === 'MCP tools')?.tokens);
    expect(manager!.notMeasured.map((part) => part.part)).toEqual(['plugins']);
  });

  it('gives no first request beside a breakdown whose session stored a later one as first', async () => {
    const answer = await serviceOver(
      [
        start('r-geniro', { firstRequestContextTokens: 139_000 }),
        start('r-geniro', {
          seq: 9,
          sessionId: 'r-geniro-manager-stale',
          firstRequestContextTokens: 144_982,
          firstRequestFromStream: false,
          numTurns: 3,
        }),
      ],
      undefined,
      [storedReading({ sessionId: 'r-geniro-manager-stale' })],
    ).measure({ slug: 'dev-team', team: TEAM, settings: {} });

    const manager = answer.members.find(
      (entry) => entry.memberId === 'manager',
    );
    expect(manager).toMatchObject({
      starts: 1,
      baseTokens: 139_000,
      contextReading: {
        firstRequestTokens: null,
        firstRequestLessCliTotalTokens: null,
      },
    });
  });

  it('keeps the CLI’s breakdown of a member with no measured start in that project', async () => {
    const answer = await serviceOver(
      [
        start('r-geniro', {
          firstRequestContextTokens: 144_982,
          firstRequestFromStream: false,
          numTurns: 3,
        }),
        start('r-loose', {}),
      ],
      undefined,
      [storedReading({}), storedReading({ sessionId: 'older' })],
    ).measure({ slug: 'dev-team', team: TEAM, settings: {} });

    expect(
      answer.members.filter((entry) => entry.memberId === 'manager'),
    ).toMatchObject([
      { project: { name: 'scratch-folder' }, starts: 1, contextReading: null },
      {
        project: { projectId: 'p1', name: 'Geniro' },
        model: 'sonnet',
        starts: 0,
        baseTokens: null,
        contextReading: { cliTotalTokens: 125_000, firstRequestTokens: null },
        notMeasured: [{ part: 'plugins' }],
      },
    ]);
  });

  it('keeps a first request below the CLI’s total as a negative difference, never clamped', async () => {
    const answer = await serviceOver(
      [start('r-geniro', { firstRequestContextTokens: 100_000 })],
      undefined,
      [storedReading({})],
    ).measure({ slug: 'dev-team', team: TEAM, settings: {} });

    const manager = answer.members.find(
      (entry) => entry.memberId === 'manager',
    );
    expect(manager?.contextReading?.firstRequestLessCliTotalTokens).toBe(
      100_000 - 125_000,
    );
  });

  it('keeps the old estimate and names the parts not measured when no session stored a breakdown', async () => {
    const answer = await serviceOver([start('r-geniro', {})]).measure({
      slug: 'dev-team',
      team: TEAM,
      settings: {},
    });

    const manager = answer.members.find(
      (entry) => entry.memberId === 'manager',
    );
    expect(manager).toMatchObject({
      baseTokens: 144_982,
      baseSource: 'lastRequest',
      contextReading: null,
    });
    const reviewer = answer.members.find(
      (entry) => entry.memberId === 'reviewer',
    );
    expect(reviewer).toMatchObject({ baseSource: null, contextReading: null });
  });

  it('says why for a CLI whose files and servers are not known, and gives a member with no start no base', async () => {
    const answer = await serviceOver([
      start('r-loose', {
        memberId: 'handyman',
        agent: 'cursor-agent',
        contextTokens: 119_207,
      }),
    ]).measure({ slug: 'dev-team', team: TEAM, settings: {} });

    const handyman = answer.members.find(
      (entry) => entry.memberId === 'handyman',
    );
    expect(handyman).toMatchObject({
      project: { projectId: null, name: 'scratch-folder' },
      baseTokens: 119_207,
      repoFiles: null,
      repoFilesUnavailableReason: expect.stringContaining(
        'Cursor picks its rules',
      ),
      cliRemainderTokens: 119_207 - 18_000,
      mcpServers: null,
      mcpServersUnavailableReason: expect.any(String),
    });
    const reviewer = answer.members.find(
      (entry) => entry.memberId === 'reviewer',
    );
    expect(reviewer).toMatchObject({
      starts: 0,
      baseTokens: null,
      cliRemainderTokens: null,
      cliRemainderUnavailableReason:
        'no fresh session of this member with a measured start in the runs read',
      teamBlockTokens: 12_000,
      teamBlockUnavailableReason: null,
      project: null,
    });
  });

  it('reads only the runs of the project asked for', async () => {
    const answer = await serviceOver([
      start('r-geniro', {}),
      start('r-loose', { contextTokens: 199_000 }),
    ]).measure({ slug: 'dev-team', team: TEAM, settings: {}, projectId: 'p1' });

    expect(readFor).toEqual([['r-geniro']]);
    expect(answer.runsRead).toBe(1);
    expect(
      answer.members
        .filter((entry) => entry.memberId === 'manager')
        .map((entry) => entry.baseTokens),
    ).toEqual([144_982]);
  });
  it('groups by the folder when a run’s project cannot be read', async () => {
    const answer = await serviceOver([start('r-geniro', {})], () =>
      Promise.reject(new Error('SQLITE_BUSY')),
    ).measure({ slug: 'dev-team', team: TEAM, settings: {} });

    expect(
      answer.members.find((entry) => entry.memberId === 'manager')!.project,
    ).toEqual({ projectId: null, name: basename(repo) });
  });

  it('reads the MCP servers of the pool member that ran the start, under its own profile', async () => {
    const pooled = teamOf([
      member('manager', {
        configDir: '/profiles/first',
        pool: [
          { agent: 'claude', configDir: '/profiles/second' },
          { agent: 'claude', configDir: '/profiles/third' },
        ],
      }),
    ]);

    await serviceOver([start('r-geniro', { poolMember: 3 })]).measure({
      slug: 'dev-team',
      team: pooled,
      settings: {},
    });

    expect(harvested).toEqual([['claude', repo, '/profiles/third']]);
  });

  it('says why neither its block nor the CLI remainder is measured for a member no longer in the team', async () => {
    const answer = await serviceOver([
      start('r-geniro', { memberId: 'retired' }),
    ]).measure({ slug: 'dev-team', team: TEAM, settings: {} });

    expect(
      answer.members.find((entry) => entry.memberId === 'retired'),
    ).toMatchObject({
      baseTokens: 144_982,
      teamBlockTokens: null,
      teamBlockUnavailableReason:
        'the member is no longer in the team, so its instruction block cannot be composed',
      cliRemainderTokens: null,
      cliRemainderShare: null,
      cliRemainderUnavailableReason:
        "it is the base less Geniro's instruction block, which was not measured",
    });
  });
});
