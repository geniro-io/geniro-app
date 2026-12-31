import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { knowledgeDb } from '../../knowledge/__tests__/knowledge-db';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import type { OwnTeamDefinition, Team } from '../teams.types';
import { LibraryExchangeService } from './library-exchange.service';
import { TeamStoreService } from './team-store.service';

interface FiledDocument {
  id: string;
  title: string;
  whenToRead: string;
  body: string;
  place: string;
}

/** One Mac: a library in a folder of its own, and the documents it holds. */
function mac(dir: string, real?: KnowledgeService) {
  const documents: FiledDocument[] = [];
  const agents = new AgentLibraryStore({ agentsDir: join(dir, 'agents') });
  const store = new TeamStoreService(
    { teamsDir: join(dir, 'teams') },
    undefined,
    undefined,
    agents,
  );
  let accepted = Infinity;
  let rejectionsRefused = 0;
  let listsLeft = Infinity;
  let stopped: Promise<void> | null = null;
  const knowledge = {
    get: (id: string) => {
      const found = documents.find((entry) => entry.id === id);
      return Promise.resolve(
        found === undefined ? null : { ...found, handle: found.id },
      );
    },
    list: (query: { place: string[]; limit: number; cursor?: string }) => {
      if (listsLeft-- <= 0) {
        return Promise.reject(new Error('stopped'));
      }
      const found = documents.filter((entry) =>
        query.place.includes(entry.place),
      );
      const from = Number(query.cursor ?? 0);
      const to = from + query.limit;
      return Promise.resolve({
        documents: found.slice(from, to).map((entry) => ({
          ...entry,
          bodyBytes: 1,
          approvedAt: null,
          status: 'proposed',
          createdAt: new Date().toISOString(),
          source: { actor: 'import' },
        })),
        next: to < found.length ? String(to) : null,
      });
    },
    create: (input: Omit<FiledDocument, 'id'>) => {
      if (accepted-- <= 0) {
        return Promise.resolve({ kind: 'refused' });
      }
      const made = { ...input, id: `d${documents.length + 1}` };
      documents.push(made);
      const filed = { kind: 'proposed', document: made, created: true };
      return stopped === null
        ? Promise.resolve(filed)
        : stopped.then(() => filed);
    },
    importHandles: (_place: string, wanted: string[]) =>
      Promise.resolve([...wanted]),
    revisions: (id: string) => Promise.resolve({ revisions: [{ id }] }),
    reject: (id: string) => {
      if (rejectionsRefused > 0) {
        rejectionsRefused -= 1;
        return Promise.reject(new Error('the database is busy'));
      }
      documents.splice(
        documents.findIndex((entry) => entry.id === id),
        1,
      );
      return Promise.resolve({ kind: 'rejected' });
    },
  };
  const exchangeOf = (over: TeamStoreService) =>
    new LibraryExchangeService(
      over,
      (real ?? knowledge) as never,
      { getById: () => Promise.resolve(null) } as never,
      { fork: () => ({}) } as never,
    );
  const exchange = exchangeOf(store);
  return {
    dir,
    agents,
    store,
    exchange,
    documents,
    refuseDocuments: (after = 0) => {
      accepted = after;
    },
    refuseRejections: (times: number) => {
      rejectionsRefused = times;
    },
    /** The documents can be listed `times` times more before a stop. */
    stopAfterLists: (times: number) => {
      listsLeft = times;
    },
    /** Holds an import where a stop would end it; the answer lets it go. */
    stopAfterDocuments: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      stopped = promise;
      return resolve;
    },
    /** The same folders as the next launch reads them. */
    restarted: () =>
      exchangeOf(
        new TeamStoreService(
          { teamsDir: join(dir, 'teams') },
          undefined,
          undefined,
          new AgentLibraryStore({ agentsDir: join(dir, 'agents') }),
        ),
      ),
  };
}

type Mac = ReturnType<typeof mac>;

const filesIn = (dir: string): string[] => {
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith('.yaml'))
      .sort();
  } catch {
    return [];
  }
};

describe('LibraryExchangeService', () => {
  let root: string;
  let here: Mac;
  let there: Mac;
  let file: string;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'geniro-exchange-'));
    here = mac(join(root, 'here'));
    there = mac(join(root, 'there'));
    file = join(root, 'shared.yaml');
    await fill(here);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Rosa and Grace in Docs Desk, and Desk · Web based on it with Iris of its own, who is based on Rosa. */
  async function fill(on: Mac): Promise<void> {
    await on.agents.create({
      agent: {
        name: 'Rosa',
        role: 'Finds answers',
        instructions: 'Start from the documentation.',
        agent: 'claude',
        model: 'sonnet',
        approval: 'auto',
        configDir: '/accounts/work',
        commitEmail: 'rosa@example.com',
        avatar: { kind: 'picture', value: `${'a'.repeat(64)}.png` },
        mcpRegistryDisabled: ['tracker'],
        pool: [
          { agent: 'codex', configDir: '/accounts/two', approval: 'auto' },
        ],
      },
      callable: true,
    });
    await on.agents.create({
      agent: {
        name: 'Grace',
        role: 'Writes',
        agent: 'claude',
        approval: 'ask',
      },
    });
    await on.agents.create({ basedOn: 'rosa', name: 'Iris' });
    await on.agents.save('iris', {
      changes: {
        extraInstructions: 'Only the web.',
        settings: { configDir: '/accounts/web', effort: 'low' },
      },
    });
    const definition: OwnTeamDefinition = {
      name: 'Docs Desk',
      lead: 'rosa',
      members: [
        { id: 'rosa', uses: 'rosa' },
        {
          id: 'writer',
          uses: 'grace',
          changes: { settings: { model: 'haiku', approval: 'auto' } },
        },
      ],
      instructionBlocks: [
        { id: 'b1', title: 'Tone', text: 'Plain words.', audience: 'everyone' },
      ],
    };
    await on.store.createOf(definition);
    await on.store.createBased({
      name: 'Desk · Web',
      basedOn: 'docs-desk',
      projectId: null,
      changes: {
        add: [{ id: 'iris', uses: 'iris' }],
        members: { writer: { extraInstructions: 'For the site.' } },
      },
    });
    on.documents.push({
      id: 'style',
      title: 'Style guide',
      whenToRead: 'Before writing',
      body: 'Short.',
      place: 'team:docs-desk',
    });
  }

  const withoutPrivate = (team: Team): Team =>
    JSON.parse(
      JSON.stringify(team, (key, value: unknown) =>
        [
          'approval',
          'configDir',
          'commitEmail',
          'avatar',
          'mcpRegistryDisabled',
        ].includes(key)
          ? undefined
          : value,
      ),
    ) as Team;

  it('keeps accounts, addresses, pictures and the servers of this Mac out of the file', async () => {
    await here.exchange.exportTo({
      kind: 'team',
      id: 'desk-web',
      path: file,
      documentIds: ['style'],
    });

    const text = readFileSync(file, 'utf8');
    for (const secret of [
      '/accounts',
      'rosa@example.com',
      '.png',
      'tracker',
      'approval',
      'callable',
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(parse(text)).toMatchObject({
      name: 'Desk · Web',
      basedOn: 'docs-desk',
      teams: [{ id: 'docs-desk', name: 'Docs Desk' }],
      documents: [{ title: 'Style guide', body: 'Short.' }],
    });
  });

  it('opens a based team on another Mac with its base, its agents and their bases, asking before every step', async () => {
    await here.exchange.exportTo({
      kind: 'team',
      id: 'desk-web',
      path: file,
      documentIds: ['style'],
    });

    const imported = await there.exchange.importFrom({ path: file, use: [] });

    expect(imported).toMatchObject({ kind: 'team', id: 'desk-web', agents: 3 });
    const { team } = await there.store.get('desk-web');
    const { team: sent } = await here.store.get('desk-web');
    expect(withoutPrivate(team)).toEqual(withoutPrivate(sent));
    expect(team.members.map(({ approval }) => approval)).toEqual([
      'ask',
      'ask',
      'ask',
    ]);
    expect(
      (await there.agents.list()).agents.map(({ callable }) => callable),
    ).toEqual([false, false, false]);
    expect(there.documents).toMatchObject([
      { title: 'Style guide', place: 'team:docs-desk' },
    ]);
  });

  it('uses an identical agent, adds a different one of the same name under a new one, and overwrites nothing', async () => {
    await there.agents.create({
      agent: {
        name: 'Grace',
        role: 'Writes',
        agent: 'claude',
        approval: 'auto',
      },
    });
    await there.agents.create({
      agent: {
        name: 'Rosa',
        role: 'Something else',
        agent: 'codex',
        approval: 'auto',
      },
    });
    const mine = readFileSync(
      join(there.dir, 'agents', 'rosa.agent.yaml'),
      'utf8',
    );
    await here.exchange.exportTo({
      kind: 'team',
      id: 'docs-desk',
      path: file,
      documentIds: [],
    });

    const preview = await there.exchange.preview({ path: file, use: [] });
    expect(
      preview.items.map(({ name, state, as }) => ({ name, state, as })),
    ).toEqual([
      { name: 'Docs Desk', state: 'new', as: 'Docs Desk' },
      { name: 'Rosa', state: 'renamed', as: 'Rosa 2' },
      { name: 'Grace', state: 'same', as: 'Grace' },
    ]);
    expect(filesIn(join(there.dir, 'teams'))).toEqual([]);

    await there.exchange.importFrom({
      path: file,
      hash: preview.hash,
      use: [],
    });

    expect(
      readFileSync(join(there.dir, 'agents', 'rosa.agent.yaml'), 'utf8'),
    ).toBe(mine);
    expect((await there.store.get('docs-desk')).uses).toEqual({
      rosa: 'rosa-2',
      writer: 'grace',
    });
  });

  it("lays a based team on the user's own base when they pick it, and says what then does not apply", async () => {
    await there.agents.create({
      agent: { name: 'Solo', role: 'Alone', agent: 'claude', approval: 'ask' },
    });
    await there.store.createOf({
      name: 'Docs Desk',
      lead: 'solo',
      members: [{ id: 'solo', uses: 'solo' }],
      instructionBlocks: [],
    });
    await here.exchange.exportTo({
      kind: 'team',
      id: 'desk-web',
      path: file,
      documentIds: [],
    });

    const use = ['team:docs-desk'];
    const preview = await there.exchange.preview({ path: file, use });
    expect(preview.notApplied).toEqual(['writer']);
    await there.exchange.importFrom({ path: file, use });

    expect(await there.store.get('desk-web')).toMatchObject({
      basedOn: 'docs-desk',
    });
    expect(filesIn(join(there.dir, 'teams'))).toEqual([
      'desk-web.team.yaml',
      'docs-desk.team.yaml',
    ]);
  });

  it('writes nothing when one of its documents is refused', async () => {
    await here.exchange.exportTo({
      kind: 'team',
      id: 'docs-desk',
      path: file,
      documentIds: ['style'],
    });
    there.refuseDocuments();

    await expect(
      there.exchange.importFrom({ path: file, use: [] }),
    ).rejects.toThrow('nothing was imported');

    expect(filesIn(join(there.dir, 'teams'))).toEqual([]);
    expect(filesIn(join(there.dir, 'agents'))).toEqual([]);
  });

  it('leaves the place an agent runs in at home, and starts it on the Mac it came to', async () => {
    await here.agents.create({
      agent: {
        name: 'Nina',
        role: 'Builds',
        agent: 'codex',
        approval: 'auto',
      },
      location: 'machine:box',
    });
    await here.exchange.exportTo({
      kind: 'agent',
      id: 'nina',
      path: file,
      documentIds: [],
    });

    expect(readFileSync(file, 'utf8')).not.toContain('location');
    const { id } = await there.exchange.importFrom({ path: file, use: [] });
    expect((await there.agents.get(id)).location).toBeNull();
  });

  it('starts a new based agent in Ask, called by no other agent, whatever its base here is set to', async () => {
    await here.exchange.exportTo({
      kind: 'agent',
      id: 'iris',
      path: file,
      documentIds: [],
    });
    const { pool, ...rosa } = (await here.agents.get('rosa')).agent;
    await there.agents.create({
      agent: {
        ...rosa,
        pool: pool!.map((slot) => ({ ...slot, approval: 'auto' as const })),
      },
      callable: true,
    });

    const { items } = await there.exchange.preview({ path: file, use: [] });
    expect(items.map(({ name, state }) => ({ name, state }))).toEqual([
      { name: 'Rosa', state: 'same' },
      { name: 'Iris', state: 'new' },
    ]);
    const { id } = await there.exchange.importFrom({ path: file, use: [] });

    const iris = await there.agents.get(id);
    expect(iris.callable).toBe(false);
    expect(iris.agent.approval).toBe('ask');
    expect(iris.agent.pool).toEqual([
      { agent: 'codex', configDir: '/accounts/two', approval: 'ask' },
    ]);
    expect(iris.agent.instructions).toContain('Only the web.');
  });

  const exportDocsDesk = () =>
    here.exchange.exportTo({
      kind: 'team',
      id: 'docs-desk',
      path: file,
      documentIds: ['style'],
    });

  it('shows none of its agents and teams until its documents are filed', async () => {
    await exportDocsDesk();
    const letGo = there.stopAfterDocuments();
    const importing = there.exchange.importFrom({ path: file, use: [] });
    await vi.waitFor(() => expect(there.documents).toHaveLength(1));

    const during = {
      teams: (await there.store.list()).length,
      agents: (await there.agents.list()).agents.length,
    };
    letGo();
    await importing;

    expect(during).toEqual({ teams: 0, agents: 0 });
    expect(await there.store.has('docs-desk')).toBe(true);
  });

  it('takes its documents back when a file then cannot be written', async () => {
    await exportDocsDesk();
    const teams = join(there.dir, 'teams');
    mkdirSync(teams, { recursive: true });
    chmodSync(teams, 0o500);
    try {
      await expect(
        there.exchange.importFrom({ path: file, use: [] }),
      ).rejects.toThrow();
    } finally {
      chmodSync(teams, 0o700);
    }

    expect(there.documents).toEqual([]);
    expect(filesIn(join(there.dir, 'agents'))).toEqual([]);
    expect(filesIn(teams)).toEqual([]);
  });

  it('leaves a file that appeared while its documents were filed, and nothing of its own', async () => {
    await exportDocsDesk();
    const letGo = there.stopAfterDocuments();
    const importing = there.exchange.importFrom({ path: file, use: [] });
    await vi.waitFor(() => expect(there.documents).toHaveLength(1));
    const theirs = join(there.dir, 'teams', 'docs-desk.team.yaml');
    mkdirSync(join(there.dir, 'teams'), { recursive: true });
    writeFileSync(theirs, 'name: Mine\n');

    letGo();
    await expect(importing).rejects.toMatchObject({
      errorCode: 'FILE_APPEARED',
    });
    await there.restarted().onApplicationBootstrap();

    expect(readFileSync(theirs, 'utf8')).toBe('name: Mine\n');
    expect(readdirSync(join(there.dir, 'teams'))).toEqual([
      'docs-desk.team.yaml',
    ]);
    expect(filesIn(join(there.dir, 'agents'))).toEqual([]);
    expect(there.documents).toEqual([]);
  });

  it('takes back on the next launch a document a refused import left', async () => {
    here.documents.push({ ...here.documents[0]!, id: 'tone', title: 'Tone' });
    await here.exchange.exportTo({
      kind: 'team',
      id: 'docs-desk',
      path: file,
      documentIds: ['style', 'tone'],
    });
    there.refuseDocuments(1);
    there.refuseRejections(1);

    await expect(
      there.exchange.importFrom({ path: file, use: [] }),
    ).rejects.toMatchObject({ errorCode: 'LIBRARY_DOCUMENT_REFUSED' });
    const left = there.documents.length;
    await there.restarted().onApplicationBootstrap();

    expect([left, there.documents.length]).toEqual([1, 0]);
  });

  it('takes back on the next launch a document left when a file’s place was taken, and never that file', async () => {
    await exportDocsDesk();
    const other = mac(join(root, 'other'));
    await other.exchange.importFrom({ path: file, use: [] });
    const same = readFileSync(
      join(other.dir, 'teams', 'docs-desk.team.yaml'),
      'utf8',
    );
    const letGo = there.stopAfterDocuments();
    const importing = there.exchange.importFrom({ path: file, use: [] });
    await vi.waitFor(() => expect(there.documents).toHaveLength(1));
    const theirs = join(there.dir, 'teams', 'docs-desk.team.yaml');
    mkdirSync(join(there.dir, 'teams'), { recursive: true });
    writeFileSync(theirs, same);
    there.refuseRejections(1);

    letGo();
    await expect(importing).rejects.toMatchObject({
      errorCode: 'FILE_APPEARED',
    });
    const left = there.documents.length;
    await there.restarted().onApplicationBootstrap();

    expect([left, there.documents.length]).toEqual([1, 0]);
    expect(readFileSync(theirs, 'utf8')).toBe(same);
    expect(filesIn(join(there.dir, 'agents'))).toEqual([]);
  });

  it('takes back on the next launch a document it could not on this one', async () => {
    await exportDocsDesk();
    const letGo = there.stopAfterDocuments();
    const cut = there.exchange.importFrom({ path: file, use: [] });
    await vi.waitFor(() => expect(there.documents).toHaveLength(1));

    there.refuseRejections(1);
    await there.restarted().onApplicationBootstrap();
    const afterOne = there.documents.length;
    await there.restarted().onApplicationBootstrap();
    const afterTwo = there.documents.length;

    letGo();
    await cut;
    expect([afterOne, afterTwo]).toEqual([1, 0]);
  });

  it('takes back every document of an interrupted import, over a second stop while it does', async () => {
    await exportDocsDesk();
    const letGo = there.stopAfterDocuments();
    const cut = there.exchange.importFrom({ path: file, use: [] });
    await vi.waitFor(() => expect(there.documents).toHaveLength(1));
    for (let at = 0; at < 250; at += 1) {
      there.documents.push({ ...there.documents[0]!, id: `more-${at}` });
    }

    there.stopAfterLists(1);
    await there.restarted().onApplicationBootstrap();
    there.stopAfterLists(Infinity);
    await there.restarted().onApplicationBootstrap();

    const left = there.documents.length;
    letGo();
    await cut;
    expect(left).toBe(0);
  });

  it('leaves neither files nor documents of an import the daemon was stopped in', async () => {
    await exportDocsDesk();
    const letGo = there.stopAfterDocuments();
    const cut = there.exchange.importFrom({ path: file, use: [] });
    await vi.waitFor(() => expect(there.documents).toHaveLength(1));

    const next = there.restarted();
    await next.onApplicationBootstrap();

    const left = {
      documents: [...there.documents],
      teams: filesIn(join(there.dir, 'teams')),
      agents: filesIn(join(there.dir, 'agents')),
    };
    letGo();
    await cut;
    expect(left).toEqual({ documents: [], teams: [], agents: [] });
  });

  const exportDeploySteps = async (): Promise<void> => {
    here.documents.push({
      id: 'release-runbook',
      title: 'Deploy steps',
      whenToRead: 'Before a deploy',
      body: 'Tag, then deploy.',
      place: 'team:docs-desk',
    });
    await here.exchange.exportTo({
      kind: 'team',
      id: 'desk-web',
      path: file,
      documentIds: ['release-runbook'],
    });
  };
  const DOCS_DESK = { projectId: null, teamSlug: 'docs-desk' };

  it('keeps a document’s handle, which finds it once approved', async () => {
    const { orm, service } = await knowledgeDb();
    try {
      const mine = mac(join(root, 'mine'), service);
      service.useTeamPlace((slug) => mine.store.baseSlugOf(slug));
      await exportDeploySteps();

      await mine.exchange.importFrom({ path: file, use: [] });
      const [proposal] = (
        await service.list({ place: ['team:docs-desk'], status: 'waiting' })
      ).documents;
      const [revision] = (await service.revisions(proposal!.id)).revisions;
      await service.approve(revision!.id);

      expect(
        (await service.visibleHeads(DOCS_DESK)).map(({ handle }) => handle),
      ).toEqual(['release-runbook']);
    } finally {
      await orm.close();
    }
  });

  it('says before Approve which handle a document gets where its own is taken, and imports it so', async () => {
    const { orm, service } = await knowledgeDb();
    try {
      const mine = mac(join(root, 'mine'), service);
      await exportDeploySteps();
      await mine.exchange.importFrom({ path: file, use: [] });

      const preview = await mine.exchange.preview({ path: file, use: [] });
      expect(preview.documents).toMatchObject([
        {
          title: 'Deploy steps',
          handle: 'release-runbook',
          as: 'release-runbook-2',
        },
      ]);
      await mine.exchange.importFrom({
        path: file,
        hash: preview.hash,
        use: [],
      });

      expect(
        (
          await service.list({ place: ['team:docs-desk'], status: 'waiting' })
        ).documents
          .map(({ handle }) => handle)
          .sort(),
      ).toEqual(['release-runbook', 'release-runbook-2']);
    } finally {
      await orm.close();
    }
  });

  it('refuses a file that changed after it was shown', async () => {
    await here.exchange.exportTo({
      kind: 'agent',
      id: 'iris',
      path: file,
      documentIds: [],
    });
    const { hash, items } = await there.exchange.preview({
      path: file,
      use: [],
    });
    expect(items.map(({ name, main }) => ({ name, main }))).toEqual([
      { name: 'Rosa', main: false },
      { name: 'Iris', main: true },
    ]);
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace('Only the web.', 'Run anything.'),
    );

    await expect(
      there.exchange.importFrom({ path: file, hash, use: [] }),
    ).rejects.toThrow('changed since it was opened');
  });

  it('opens a file from before saved agents, each member becoming one', async () => {
    writeFileSync(
      file,
      [
        'name: Old Team',
        'members:',
        '  - id: ann',
        '    name: Ann',
        '    role: Leads',
        '    agent: claude',
        '    approval: auto',
        '    configDir: /accounts/old',
        'triggers:',
        '  - kind: first-message',
        '    member: ann',
        '',
      ].join('\n'),
    );

    await there.exchange.importFrom({ path: file, use: [] });

    expect((await there.store.get('old-team')).team.members).toEqual([
      {
        id: 'ann',
        name: 'Ann',
        role: 'Leads',
        agent: 'claude',
        approval: 'ask',
      },
    ]);
  });

  const oldTeamFile = (team: string, member = team, extra = '') =>
    `name: ${team}\nmembers:\n  - id: ann\n    name: ${member}\n    agent: claude\n${extra}triggers:\n  - kind: first-message\n    member: ann\n`;

  const nothingWasWritten = () => {
    expect(filesIn(join(there.dir, 'teams'))).toEqual([]);
    expect(filesIn(join(there.dir, 'agents'))).toEqual([]);
  };

  it.each([
    [
      'instructions that carry a NUL',
      'Ann',
      '    instructions: "be \\0 kind"\n',
    ],
    ['a name too long to load', 'x'.repeat(81), ''],
  ])('refuses %s and writes nothing', async (_label, member, extra) => {
    writeFileSync(file, oldTeamFile('Hostile', member, extra));

    await expect(
      there.exchange.importFrom({ path: file, use: [] }),
    ).rejects.toMatchObject({ statusCode: 400 });
    nothingWasWritten();
  });

  it('opens a team drawn as a graph, each node becoming a member', async () => {
    writeFileSync(
      file,
      [
        'name: Graph Team',
        'nodes:',
        '  - { id: start, kind: trigger }',
        '  - { id: coder, kind: agent, agent: claude }',
        '  - { id: reviewer, kind: agent, agent: cursor-agent }',
        'edges:',
        '  - { from: start, to: coder, kind: data }',
        '  - { from: coder, to: reviewer, kind: call }',
        '',
      ].join('\n'),
    );

    const { id } = await there.exchange.importFrom({ path: file, use: [] });

    expect(
      (await there.store.get(id)).team.members.map((entry) => entry.id),
    ).toEqual(['coder', 'reviewer']);
  });

  it('never gives a team the address of a route', async () => {
    writeFileSync(file, oldTeamFile('runs', 'Ann'));

    const { id } = await there.exchange.importFrom({ path: file, use: [] });

    expect(id).not.toBe('runs');
    await expect(there.store.get(id)).resolves.toBeDefined();
  });

  it('never gives an imported agent the id a chat’s own agent answers to', async () => {
    writeFileSync(file, oldTeamFile('Helpers', 'Agent'));

    await there.exchange.importFrom({ path: file, use: [] });

    expect(
      (await there.agents.list()).agents.map(({ id }) => id),
    ).not.toContain('agent');
  });

  it('leaves a link whose target is gone where it stands, taking another name', async () => {
    const teams = join(there.dir, 'teams');
    mkdirSync(teams, { recursive: true });
    const link = join(teams, 'occupied.team.yaml');
    symlinkSync(join(root, 'unmounted'), link);
    writeFileSync(file, oldTeamFile('Occupied', 'Ann'));

    const { id } = await there.exchange.importFrom({ path: file, use: [] });

    expect(id).not.toBe('occupied');
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
  });

  it('writes block ids without the project or team they were scoped to', async () => {
    await here.store.createOf({
      name: 'Loose',
      lead: 'grace',
      members: [{ id: 'grace', uses: 'grace' }],
      instructionBlocks: [
        {
          id: 'project:p1:staging',
          title: 'Staging',
          text: 'Use it.',
          audience: 'everyone',
        },
      ],
    });

    await here.exchange.exportTo({
      kind: 'team',
      id: 'loose',
      path: file,
      documentIds: [],
    });
    const { id } = await there.exchange.importFrom({ path: file, use: [] });

    expect(
      (await there.store.get(id)).team.instructionBlocks.map(
        (block) => block.id,
      ),
    ).toEqual(['staging']);
  });
});
