import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ConflictException, NotFoundException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunWire } from '../../agents/chat.types';
import type { ChatService } from '../../agents/services/chat.service';
import type { ThreadAnalysisService } from '../../agents/services/thread-analysis.service';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import type { MemoryService } from '../../memory/services/memory.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import { keepInProject } from '../__tests__/based-teams';
import { member, teamOf } from '../__tests__/team-builders';
import type { StartTeamChatInput, Team } from '../teams.types';
import { teamJsonSchema } from '../utils/team-json-schema';
import { TeamChatService } from './team-chat.service';
import type { TeamExecutorService } from './team-executor.service';
import type { TeamLibraryService } from './team-library.service';
import { TeamOverlayService } from './team-overlay.service';
import { TeamStoreService } from './team-store.service';

const WF: Team = teamOf([member('lead')], { name: 'Dev Team' });

const CHIPS: StartTeamChatInput = {
  agentKind: 'claude',
  model: 'opus',
  approval: 'acceptEdits',
};

function runWire(id: string): RunWire {
  return { id } as RunWire;
}

describe('TeamChatService', () => {
  let dir: string;
  let store: TeamStoreService;
  let chats: {
    findTeamChat: ReturnType<typeof vi.fn>;
    createChat: ReturnType<typeof vi.fn>;
    refreshTeamInstructions: ReturnType<typeof vi.fn>;
    bindTeamChatProject: ReturnType<typeof vi.fn>;
    useTeamBrief: ReturnType<typeof vi.fn>;
    useTeamRunFacts: ReturnType<typeof vi.fn>;
    deleteTeamChats: ReturnType<typeof vi.fn>;
    offeredApproval: ReturnType<typeof vi.fn>;
    listTeamChats: ReturnType<typeof vi.fn>;
  };
  let analyses: { deleteTeamAnalyses: ReturnType<typeof vi.fn> };
  let knowledge: {
    settleDeletedTeam: ReturnType<typeof vi.fn>;
    useTeamPlace: ReturnType<typeof vi.fn>;
    useTeamTexts: ReturnType<typeof vi.fn>;
  };
  let memory: {
    enabled: boolean;
    settleDeletedTeam: ReturnType<typeof vi.fn>;
    useTeamPlace: ReturnType<typeof vi.fn>;
  };
  let library: { refuseDeleteInUse: ReturnType<typeof vi.fn> };
  let service: TeamChatService;
  const executor = { liveFactsOf: vi.fn() };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-team-chat-'));
    store = new TeamStoreService({ teamsDir: dir });
    chats = {
      findTeamChat: vi.fn().mockResolvedValue(null),
      createChat: vi.fn().mockResolvedValue(runWire('new-run')),
      refreshTeamInstructions: vi.fn().mockResolvedValue(undefined),
      bindTeamChatProject: vi.fn().mockResolvedValue(undefined),
      useTeamBrief: vi.fn(),
      useTeamRunFacts: vi.fn(),
      deleteTeamChats: vi.fn().mockResolvedValue({ deleted: 2 }),
      offeredApproval: vi.fn(
        (_kind: string, approval: string | undefined) => approval,
      ),
      listTeamChats: vi.fn().mockResolvedValue([]),
    };
    analyses = { deleteTeamAnalyses: vi.fn().mockResolvedValue(undefined) };
    memory = {
      enabled: true,
      settleDeletedTeam: vi.fn(async () => 0),
      useTeamPlace: vi.fn(),
    };
    knowledge = {
      settleDeletedTeam: vi.fn(async () => ({
        moved: 0,
        deleted: 0,
        renamed: [],
      })),
      useTeamPlace: vi.fn(),
      useTeamTexts: vi.fn(),
    };
    library = { refuseDeleteInUse: vi.fn(async () => undefined) };
    const projects = {
      getById: async (id: string) =>
        id === 'p1' ? { id, name: 'Geniro', teamSlug: null } : null,
      listAll: async () => [{ id: 'p1', name: 'Geniro', teamSlug: null }],
    };
    service = new TeamChatService(
      store,
      chats as unknown as ChatService,
      analyses as unknown as ThreadAnalysisService,
      memory as unknown as MemoryService,
      knowledge as unknown as KnowledgeService,
      new TeamOverlayService(
        store,
        projects as unknown as ProjectDao,
        { fork: () => ({}) } as never,
      ),
      executor as unknown as TeamExecutorService,
      library as unknown as TeamLibraryService,
    );
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('hands the chat rows of a team run what its engine reads', () => {
    service.onModuleInit();

    const [source] = chats.useTeamRunFacts.mock.calls[0] as [
      Parameters<ChatService['useTeamRunFacts']>[0],
    ];
    source('run-1');

    expect(executor.liveFactsOf).toHaveBeenCalledWith('run-1');
  });

  it('starts the chat in the library directory, pointed at the team file', async () => {
    const { slug } = await store.create(WF);

    await service.start(slug, CHIPS);

    const [input] = chats.createChat.mock.calls[0] as [
      Parameters<ChatService['createChat']>[0],
    ];
    expect(input.cwd).toBe(dir);
    expect(input.editsTeamSlug).toBe(slug);
    expect(input.teamInstructions).toContain(join(dir, `${slug}.team.yaml`));
    expect(input.teamInstructions).toContain(`slug \`${slug}\``);
  });

  it('writes the generated schema beside the teams and points the brief at it', async () => {
    const { slug } = await store.create(WF);

    await service.start(slug, CHIPS);

    const [input] = chats.createChat.mock.calls[0] as [
      Parameters<ChatService['createChat']>[0],
    ];
    const schemaPath = join(dir, '.team.schema.json');
    expect(input.teamInstructions).toContain(schemaPath);
    expect(await readFile(schemaPath, 'utf8')).toBe(teamJsonSchema());
    // A dotfile beside the teams must not appear as a library entry.
    expect((await store.list()).map((entry) => entry.slug)).toEqual([slug]);
  });

  it('carries the composer chips through to the chat', async () => {
    const { slug } = await store.create(WF);

    await service.start(slug, CHIPS);

    const [input] = chats.createChat.mock.calls[0] as [
      Parameters<ChatService['createChat']>[0],
    ];
    expect(input.agentKind).toBe('claude');
    expect(input.model).toBe('opus');
    expect(input.approval).toBe('acceptEdits');
  });

  it('starts on the CLI’s own default when the dock’s mode is one it does not offer', async () => {
    // The dock defaults to acceptEdits, which cursor does not offer; refusing
    // it would leave a cursor builder chat that cannot open at all.
    const { slug } = await store.create(WF);
    chats.offeredApproval.mockReturnValue(undefined);

    await service.start(slug, { ...CHIPS, agentKind: 'cursor-agent' });

    expect(chats.offeredApproval).toHaveBeenCalledWith(
      'cursor-agent',
      'acceptEdits',
    );
    const [input] = chats.createChat.mock.calls[0] as [
      Parameters<ChatService['createChat']>[0],
    ];
    expect(input.approval).toBeUndefined();
  });

  it('titles the thread after the team, so it is findable in the sidebar', async () => {
    const { slug } = await store.create(WF);

    await service.start(slug, CHIPS);

    const [input] = chats.createChat.mock.calls[0] as [
      Parameters<ChatService['createChat']>[0],
    ];
    expect(input.title).toBe('Team: Dev Team');
  });

  it('starts, lists and reopens a chat about a team whose file does not load, by the name it states', async () => {
    const path = join(dir, 'broken.team.yaml');
    await writeFile(path, 'name: Broken Team\nmembers: nobody\n');

    await service.start('broken', CHIPS);
    await expect(service.list('broken')).resolves.toEqual([]);
    chats.findTeamChat.mockResolvedValue(runWire('existing-run'));
    await expect(service.reopen('broken', 'existing-run')).resolves.toEqual(
      runWire('existing-run'),
    );

    const [input] = chats.createChat.mock.calls[0] as [
      Parameters<ChatService['createChat']>[0],
    ];
    expect(input.title).toBe('Team: Broken Team');
    expect(input.teamInstructions).toContain(path);
  });

  it('refuses a chat about a team the library does not hold', async () => {
    await expect(service.start('missing', CHIPS)).rejects.toThrow(
      NotFoundException,
    );
    expect(chats.createChat).not.toHaveBeenCalled();
  });

  it('looks the builder chat up without opening one', async () => {
    expect(await service.find('reviewer')).toBeNull();
    chats.findTeamChat.mockResolvedValue(runWire('existing-run'));

    expect((await service.find('reviewer'))?.id).toBe('existing-run');
    expect(chats.findTeamChat).toHaveBeenCalledWith('reviewer');
    expect(chats.createChat).not.toHaveBeenCalled();
  });

  it('reopens an earlier chat about the team and creates nothing', async () => {
    const { slug } = await store.create(WF);
    chats.findTeamChat.mockResolvedValue(runWire('existing-run'));

    await expect(service.reopen(slug, 'existing-run')).resolves.toEqual(
      runWire('existing-run'),
    );
    expect(chats.findTeamChat).toHaveBeenCalledWith(slug, 'existing-run');
    expect(chats.createChat).not.toHaveBeenCalled();
  });

  it('refuses to reopen a chat that is not about the team', async () => {
    const { slug } = await store.create(WF);

    await expect(service.reopen(slug, 'elsewhere')).rejects.toThrow(
      NotFoundException,
    );
    expect(chats.refreshTeamInstructions).not.toHaveBeenCalled();
  });

  it('starts a builder chat bound to no project, and unbinds a reopened one bound before', async () => {
    const { slug } = await store.create(WF);
    await keepInProject(store, slug, 'p1');

    await service.start(slug, CHIPS);

    const [input] = chats.createChat.mock.calls[0] as [
      Parameters<ChatService['createChat']>[0],
    ];
    expect(input.editsProjectId).toBeUndefined();
    expect(input.teamInstructions).not.toContain('PROJECT OVERLAY —');

    chats.findTeamChat.mockResolvedValue(runWire('existing-run'));
    await service.reopen(slug, 'existing-run');

    expect(chats.bindTeamChatProject).toHaveBeenCalledWith(
      'existing-run',
      null,
    );
    expect(chats.refreshTeamInstructions).toHaveBeenCalledWith(
      'existing-run',
      expect.not.stringContaining('PROJECT OVERLAY —'),
    );
  });

  // Otherwise a conversation opened before an update, or before the team
  // was renamed, stays briefed on the old format and the old name for good.
  it('re-briefs a reopened chat with the current team name', async () => {
    const { slug } = await store.create(WF);
    await store.save(slug, { ...WF, name: 'Review Team' });
    chats.findTeamChat.mockResolvedValue(runWire('existing-run'));

    await service.reopen(slug, 'existing-run');

    expect(chats.refreshTeamInstructions).toHaveBeenCalledWith(
      'existing-run',
      expect.stringContaining('"Review Team"'),
    );
  });

  it('hands the chat service the brief of the team as it stands, for every turn of a builder chat', async () => {
    const { slug } = await store.create(WF);
    service.onModuleInit();
    const source = chats.useTeamBrief.mock.calls[0]?.[0] as (
      slug: string,
      cwd: string,
    ) => Promise<string>;
    await store.save(slug, { ...WF, name: 'Review Team' });

    const brief = await source(slug, dir);

    expect(brief).toContain('"Review Team"');
    expect(brief).toContain(join(dir, `${slug}.team.yaml`));
    expect(brief).toContain('Its directory is\nyour working directory');
  });

  it('tells a chat opened before the library moved where the library is now', async () => {
    const { slug } = await store.create(WF);
    service.onModuleInit();
    const source = chats.useTeamBrief.mock.calls[0]?.[0] as (
      slug: string,
      cwd: string,
    ) => Promise<string>;
    const legacy = await mkdtemp(join(tmpdir(), 'geniro-legacy-library-'));
    try {
      const brief = await source(slug, legacy);

      expect(brief).not.toContain('your working directory');
      expect(brief).toContain(`Its directory,\n${dir}, holds`);
    } finally {
      await rm(legacy, { recursive: true, force: true });
    }
  });

  it('still briefs a chat whose team file no longer parses, so it can repair it', async () => {
    const { slug } = await store.create(WF);
    service.onModuleInit();
    const source = chats.useTeamBrief.mock.calls[0]?.[0] as (
      slug: string,
      cwd: string,
    ) => Promise<string>;
    await writeFile(join(dir, `${slug}.team.yaml`), 'nodes: [', 'utf8');

    const brief = await source(slug, dir);

    expect(brief).toContain(`"${slug}"`);
    expect(brief).toContain(join(dir, `${slug}.team.yaml`));
  });

  it('keeps the name a team file states when only the schema refuses it, so the brief does not change', async () => {
    const { slug } = await store.create(WF);
    service.onModuleInit();
    const source = chats.useTeamBrief.mock.calls[0]?.[0] as (
      slug: string,
      cwd: string,
    ) => Promise<string>;
    const before = await source(slug, dir);
    await writeFile(
      join(dir, `${slug}.team.yaml`),
      'name: Dev Team\nnodes: 5\n',
      'utf8',
    );

    expect(await source(slug, dir)).toBe(before);
  });

  it('rewrites the schema reference when it has gone since it was written', async () => {
    const { slug } = await store.create(WF);
    service.onModuleInit();
    const source = chats.useTeamBrief.mock.calls[0]?.[0] as (
      slug: string,
      cwd: string,
    ) => Promise<string>;
    await source(slug, dir);
    await rm(join(dir, '.team.schema.json'));

    await source(slug, dir);

    expect(await readFile(join(dir, '.team.schema.json'), 'utf8')).toContain(
      '"$schema"',
    );
  });

  it('keeps the stored brief of a chat whose team is gone', async () => {
    service.onModuleInit();
    const source = chats.useTeamBrief.mock.calls[0]?.[0] as (
      slug: string,
      cwd: string,
    ) => Promise<string>;

    await expect(source('gone', dir)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('starts a new chat with the chips given even while one is already open, leaving that one alone', async () => {
    const { slug } = await store.create(WF);
    chats.findTeamChat.mockResolvedValue(runWire('existing-run'));

    await expect(
      service.start(slug, { ...CHIPS, agentKind: 'codex' }),
    ).resolves.toEqual(runWire('new-run'));

    const [input] = chats.createChat.mock.calls[0] as [
      Parameters<ChatService['createChat']>[0],
    ];
    expect(input.agentKind).toBe('codex');
    expect(input.model).toBe('opus');
    expect(input.editsTeamSlug).toBe(slug);
    expect(input.title).toBe('Team: Dev Team');
    expect(input.teamInstructions).toContain(join(dir, `${slug}.team.yaml`));
    expect(chats.refreshTeamInstructions).not.toHaveBeenCalled();
    expect(chats.deleteTeamChats).not.toHaveBeenCalled();
  });

  it('starts a second chat on a second press — starts are never joined into one', async () => {
    const { slug } = await store.create(WF);
    chats.createChat
      .mockResolvedValueOnce(runWire('first'))
      .mockResolvedValueOnce(runWire('second'));

    const [a, b] = await Promise.all([
      service.start(slug, CHIPS),
      service.start(slug, CHIPS),
    ]);

    expect([a.id, b.id].sort()).toEqual(['first', 'second']);
    expect(chats.createChat).toHaveBeenCalledTimes(2);
  });

  it('lists the chats about a team, and refuses a slug the library does not hold', async () => {
    const { slug } = await store.create(WF);
    chats.listTeamChats.mockResolvedValue([{ runId: 'a' }, { runId: 'b' }]);

    await expect(service.list(slug)).resolves.toEqual([
      { runId: 'a' },
      { runId: 'b' },
    ]);
    expect(chats.listTeamChats).toHaveBeenCalledWith(slug);
    await expect(service.list('no-such-team')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.start('no-such-team', CHIPS)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('deletes a team, the chat about it and its analyses, and settles its memories as the user chose', async () => {
    const { slug } = await store.create(WF);

    const asked = new Date('2026-12-25T10:00:00.000Z');

    await service.deleteTeam(slug, 'forget', 'global', asked);

    await expect(store.get(slug)).rejects.toThrow(NotFoundException);
    expect(chats.deleteTeamChats).toHaveBeenCalledWith(slug);
    expect(analyses.deleteTeamAnalyses).toHaveBeenCalledWith(slug);
    expect(memory.settleDeletedTeam).toHaveBeenCalledWith(
      slug,
      'forget',
      asked,
    );
  });

  it('refuses to delete a team others are based on, destroying nothing about it', async () => {
    const { slug } = await store.create(WF);
    await keepInProject(store, slug, 'p1');

    await expect(service.deleteTeam(slug, 'forget')).rejects.toMatchObject({
      errorCode: 'TEAM_HAS_BASED',
    });

    await expect(store.get(slug)).resolves.toBeDefined();
    expect(chats.deleteTeamChats).not.toHaveBeenCalled();
    expect(analyses.deleteTeamAnalyses).not.toHaveBeenCalled();
    expect(memory.settleDeletedTeam).not.toHaveBeenCalled();
  });

  it('destroys nothing of a team something still names', async () => {
    const { slug } = await store.create(WF);
    library.refuseDeleteInUse.mockRejectedValue(
      new ConflictException('LIBRARY_IN_USE', 'in use'),
    );

    await expect(service.deleteTeam(slug, 'forget')).rejects.toMatchObject({
      errorCode: 'LIBRARY_IN_USE',
    });

    await expect(store.get(slug)).resolves.toBeDefined();
    expect(chats.deleteTeamChats).not.toHaveBeenCalled();
    expect(analyses.deleteTeamAnalyses).not.toHaveBeenCalled();
    expect(memory.settleDeletedTeam).not.toHaveBeenCalled();
    expect(knowledge.settleDeletedTeam).not.toHaveBeenCalled();
  });

  it('deletes a team whose file does not load like any other, its file kept in the backups', async () => {
    const { slug } = await store.create(WF);
    const { directory, path } = store.locate(slug);
    await writeFile(path, 'name: [');

    await service.deleteTeam(slug, 'keep');

    await expect(store.get(slug)).rejects.toThrow(NotFoundException);
    expect(chats.deleteTeamChats).toHaveBeenCalledWith(slug);
    const copies = await readdir(join(directory, '.backups'));
    expect(copies).toHaveLength(1);
    expect(
      await readFile(join(directory, '.backups', copies[0]!), 'utf8'),
    ).toBe('name: [');
  });

  it('files memory and documents under the base of a team, and nowhere for one the library does not hold', async () => {
    const { slug } = await store.create(WF);
    const { child } = await keepInProject(store, slug, 'p1');
    service.onModuleInit();

    for (const { mock } of [memory.useTeamPlace, knowledge.useTeamPlace]) {
      const placeOf = mock.calls[0]![0] as (
        slug: string,
      ) => Promise<string | null>;
      await expect(placeOf(slug)).resolves.toBe(slug);
      await expect(placeOf(child)).resolves.toBe(slug);
      await expect(placeOf('no-such-team')).resolves.toBeNull();
      await expect(placeOf('../escape')).resolves.toBeNull();
    }
  });

  // The file goes first, so a slug the library never held cannot take a
  // conversation with it.
  it('destroys no chat when the team was not there to delete', async () => {
    await expect(service.deleteTeam('no-such-team', 'forget')).rejects.toThrow(
      NotFoundException,
    );
    expect(chats.deleteTeamChats).not.toHaveBeenCalled();
    expect(analyses.deleteTeamAnalyses).not.toHaveBeenCalled();
    expect(memory.settleDeletedTeam).not.toHaveBeenCalled();
  });

  it('tells the knowledge store which library teams and their members’ own files name a handle, by name and the runs that read them', async () => {
    service.onModuleInit();
    const { slug } = await store.create({
      ...WF,
      members: WF.members.map((one) => ({
        ...one,
        instructions: 'Read release-guide before shipping.',
      })),
    });
    const source = knowledge.useTeamTexts.mock.calls[0]![0] as {
      referencesTo(handles: string[]): Promise<{
        sources: unknown[];
        unread: string[];
      }>;
      nameOf(slug: string): Promise<string | null>;
    };

    const [lead] = (await store.agents.list()).agents;
    if (lead === undefined) {
      throw new Error('the member has no file of its own');
    }

    expect(await source.nameOf(slug)).toBe('Dev Team');
    expect(await source.referencesTo(['release-guide', 'release'])).toEqual({
      sources: [
        {
          kind: 'team',
          label: 'Dev Team',
          id: slug,
          audience: { projectId: null, teamSlug: slug },
          handle: 'release-guide',
        },
        {
          kind: 'agent',
          label: lead.agent.name,
          id: lead.id,
          audience: null,
          handle: 'release-guide',
        },
      ],
      unread: [],
    });

    const broken = join(store.directory, 'broken.team.yaml');
    const unread = join(store.directory, 'dev-web.team.yaml');
    for (const [path, content] of [
      [broken, 'members: ['],
      [
        unread,
        `name: Dev web\nproject: p1\nbasedOn: ${slug}\nchanges: {}\nunread: it did not parse\n`,
      ],
    ] as const) {
      await writeFile(path, content);
      const partly = await source.referencesTo(['release-guide']);
      expect(partly.sources, path).toHaveLength(2);
      expect(partly.unread, path).toEqual([
        'some teams’ texts, which could not be read',
      ]);
      await rm(path);
    }
  });

  it('finds a handle in any text of a team, a stage and a line of its own included', async () => {
    service.onModuleInit();
    const { slug } = await store.create({
      ...WF,
      stages: [
        {
          id: 'build',
          title: 'Build',
          howToWork: 'Work in order.\nbuild-guide says how.',
          goal: 'Everything in done-guide holds.',
        },
      ],
      instructionBlocks: [
        {
          id: 'all',
          title: 'Rules',
          text: 'Keep it small.\n\tblock-guide',
          audience: 'everyone',
        },
      ],
    });
    const { referencesTo } = knowledge.useTeamTexts.mock.calls[0]![0] as {
      referencesTo(handles: string[]): Promise<{
        sources: { kind: string; id: string; handle: string }[];
      }>;
    };

    await writeFile(
      join(store.directory, 'dev-web.team.yaml'),
      `name: Dev web\nproject: p1\nbasedOn: ${slug}\nchanges:\n  instructionBlocks:\n    - id: web\n      title: Web\n      audience: everyone\n      text: "On the web:\\n\\tweb-guide"\n`,
    );

    const { sources } = await referencesTo([
      'build-guide',
      'done-guide',
      'block-guide',
      'web-guide',
    ]);

    expect(sources.map(({ kind, id, handle }) => [kind, id, handle])).toEqual(
      expect.arrayContaining([
        ['team', slug, 'build-guide'],
        ['team', slug, 'done-guide'],
        ['team', slug, 'block-guide'],
        ['overlay', 'dev-web', 'web-guide'],
      ]),
    );
  });

  it('tells it which saved agents of no team name a handle, each with the runs that read it, and that some could not be read', async () => {
    service.onModuleInit();
    const made = (name: string, projectId: string | null) =>
      store.agents.create({
        agent: {
          name,
          role: 'Writes',
          instructions: 'Before shipping:\nrelease-guide says how.',
          agent: 'claude',
          approval: 'ask',
        },
        projectId,
      });
    const everywhere = await made('Grace', null);
    const inProject = await made('Rosa', 'p1');
    const { referencesTo } = knowledge.useTeamTexts.mock.calls[0]![0] as {
      referencesTo(handles: string[]): Promise<{
        sources: unknown[];
        unread: string[];
      }>;
    };

    expect(await referencesTo(['release-guide', 'release'])).toEqual({
      sources: [
        {
          kind: 'agent',
          label: 'Grace',
          id: everywhere.id,
          audience: null,
          handle: 'release-guide',
        },
        {
          kind: 'agent',
          label: 'Rosa',
          id: inProject.id,
          audience: { projectId: 'p1', teamSlug: null },
          handle: 'release-guide',
        },
      ],
      unread: [],
    });

    await writeFile(store.agents.pathOf(everywhere.id), 'name: [');
    const partly = await referencesTo(['release-guide']);
    expect(partly.sources).toHaveLength(1);
    expect(partly.unread).toEqual([
      'some saved agents’ instructions, which could not be read',
    ]);
  });
});
