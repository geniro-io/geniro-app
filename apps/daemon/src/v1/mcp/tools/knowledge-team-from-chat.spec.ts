import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { MikroORM } from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { knowledgeDb } from '../../knowledge/__tests__/knowledge-db';
import type {
  KnowledgeConfig,
  KnowledgeDocumentDto,
} from '../../knowledge/knowledge.types';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { make } from '../../memory/__tests__/memory-db';
import { Project } from '../../projects/entity/project.entity';
import { Run } from '../../runs/entity/run.entity';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import { TeamStoreService } from '../../teams/services/team-store.service';
import { describeFunction, offeredFunctions } from '../code-mode/api-catalog';
import type { McpCallContext } from '../mcp.types';
import {
  CALL,
  ordinaryChat,
  ownPlacesOnly,
} from './__tests__/knowledge-tool-fixtures';
import type { KnowledgeToolGates } from './knowledge-mcp-tool';
import { KnowledgeReadTool } from './knowledge-read/knowledge-read.tool';
import { KnowledgeSaveTool } from './knowledge-save/knowledge-save.tool';
import { KnowledgeSearchTool } from './knowledge-search/knowledge-search.tool';

type Tool = 'knowledge_search' | 'knowledge_read' | 'knowledge_save';

const TEAMS = ['team-a', 'team-b'];

const DOCUMENT = {
  title: 'Release steps',
  whenToRead: 'Cutting a release.',
  body: 'Tag first.',
  reason: 'The user asked for it.',
};

/** A result without its line marking which document it speaks of, whose id is new on every run. */
function unmarked(text: string): string {
  return text.replace(/\nDocument #[0-9a-f]{8}\./, '');
}

describe("a team's knowledge from an ordinary chat", () => {
  let orm: MikroORM;
  let knowledge: KnowledgeService;

  const agentWrites = (mode: KnowledgeConfig['agentWrites']): void => {
    knowledge.setConfig({ enabled: true, agentWrites: mode });
  };

  beforeEach(async () => {
    const db = await knowledgeDb();
    orm = db.orm;
    knowledge = db.service;
    knowledge.useTeamPlace(async (slug) =>
      TEAMS.includes(slug) ? slug : null,
    );
    agentWrites('direct');
    const em = orm.em.fork();
    em.persist(
      make(Project, {
        id: 'p1',
        name: 'Atlas',
        folder: '/atlas',
        teamSlug: 'team-b',
      }),
    );
    for (const run of [
      { id: 'chat', projectId: 'p1', projectSource: 'card' as const },
      { id: 'no-project' },
      { id: 'background', projectId: 'p1', projectSource: 'card' as const },
      { id: 'run-a', teamId: 'team-a' },
      { id: 'run-b', teamId: 'team-b' },
    ]) {
      em.persist(make(Run, run));
    }
    await em.flush();
  });

  afterEach(async () => {
    await orm.close();
  });

  const toolsOf = (gates: KnowledgeToolGates) => [
    new KnowledgeSearchTool(knowledge, gates),
    new KnowledgeReadTool(knowledge, gates),
    new KnowledgeSaveTool(knowledge, gates, {
      carryOut: () => Promise.reject(new Error('unused')),
    }),
  ];

  async function call(
    run: string,
    name: Tool,
    args: Record<string, unknown>,
  ): Promise<{ text: string; isError: boolean }> {
    const context: McpCallContext = { ...CALL, runId: run };
    const gates = ownPlacesOnly();
    if (!run.startsWith('run-')) {
      gates.teamGate.register(run, CALL.memberId, {
        runId: run,
        runTeam: 'start',
        ...(run === 'background' ? {} : { namesTeams: true as const }),
      });
    }
    const tool = toolsOf(gates).find((candidate) => candidate.name === name);
    if (tool === undefined) {
      throw new Error(`no tool ${name}`);
    }
    const answer = await tool.call(name, args, context);
    const [content] = answer.content;
    return {
      text: unmarked(content?.type === 'text' ? content.text : ''),
      isError: answer.isError === true,
    };
  }

  const all = async (): Promise<KnowledgeDocumentDto[]> => {
    const { documents } = await knowledge.list({ limit: 100 });
    const waiting = await knowledge.list({ limit: 100, status: 'waiting' });
    const ids = new Set(
      [...documents, ...waiting.documents].map(({ id }) => id),
    );
    const full = await Promise.all([...ids].map((id) => knowledge.get(id)));
    return full
      .filter((document) => document !== null)
      .sort((a, b) => a.place.localeCompare(b.place));
  };
  const places = async () =>
    (await all()).map(({ place, handle, rev, body }) => [
      place,
      handle,
      rev,
      body,
    ]);

  it('creates, finds, reads, changes and reads again in the named team, and only its runs see it', async () => {
    const created = await call('chat', 'knowledge_save', {
      ...DOCUMENT,
      team: 'team-a',
    });
    expect(created).toEqual({
      isError: false,
      text: 'Saved `release-steps` at rev 1. Agents read it now, marked unreviewed.\nPlace: team `team-a`. Document: `release-steps`, rev 1, active, unreviewed.',
    });

    const found = await call('chat', 'knowledge_search', {
      query: 'release',
      team: 'team-a',
    });
    expect(found.text).toContain('- release-steps (rev 1, team,');
    expect(found.text).toContain('Looked in: team `team-a`, then Global.');

    const read = await call('chat', 'knowledge_read', {
      handle: 'release-steps',
      team: 'team-a',
    });
    expect(read.text).toContain('Tag first.');
    expect(read.text).toContain(
      'Place: team `team-a`. Status: active, unreviewed.',
    );

    const changed = await call('chat', 'knowledge_save', {
      handle: 'release-steps',
      rev: 1,
      edits: [{ find: 'Tag first.', replace: 'Run the checks, then tag.' }],
      reason: 'The order changed.',
      team: 'team-a',
    });
    expect(changed.text).toContain(
      'Place: team `team-a`. Document: `release-steps`, rev 2, active, unreviewed.',
    );
    expect(
      (
        await call('chat', 'knowledge_read', {
          handle: 'release-steps',
          team: 'team-a',
        })
      ).text,
    ).toContain('Run the checks, then tag.');

    expect(
      (await call('run-a', 'knowledge_read', { handle: 'release-steps' })).text,
    ).toContain('Run the checks, then tag.');
    for (const run of ['run-b', 'chat', 'no-project']) {
      expect(
        await call(run, 'knowledge_read', { handle: 'release-steps' }),
      ).toMatchObject({
        isError: true,
        text: expect.stringContaining('NOT_FOUND') as string,
      });
    }
  });

  it('takes no team from a chat no user started, which keeps its own places', async () => {
    for (const [name, args] of [
      ['knowledge_save', DOCUMENT],
      ['knowledge_search', { query: 'release' }],
      ['knowledge_read', { handle: 'release-steps' }],
    ] as const) {
      expect(
        await call('background', name, { ...args, team: 'team-a' }),
      ).toMatchObject({
        isError: true,
        text: expect.stringContaining('INVALID_ARGS') as string,
      });
    }
    expect(await all()).toEqual([]);

    await call('background', 'knowledge_save', {
      ...DOCUMENT,
      place: 'project',
    });
    expect((await all()).map(({ place }) => place)).toEqual(['project:p1']);
  });

  it('refuses a team named in another letter case, and writes nothing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'teams-'));
    const store = new TeamStoreService({ teamsDir: dir });
    await store.create(
      teamOf([member('lead')], { name: 'QA team' }),
      'qa-team',
    );
    knowledge.useTeamPlace((slug) => store.baseSlugOf(slug));

    expect(
      await call('chat', 'knowledge_save', { ...DOCUMENT, team: 'QA-Team' }),
    ).toEqual({ isError: true, text: 'NO_TEAM: no team QA-Team' });
    expect(await all()).toEqual([]);
    expect(
      (await call('chat', 'knowledge_save', { ...DOCUMENT, team: 'qa-team' }))
        .isError,
    ).toBe(false);
    await rm(dir, { recursive: true, force: true });
  });

  it("files nothing in a project's default team, or any team, when the call names none", async () => {
    for (const run of ['chat', 'no-project']) {
      expect(await call(run, 'knowledge_save', DOCUMENT)).toMatchObject({
        isError: true,
        text: expect.stringContaining(
          'INVALID_DOCUMENT: say who reads it',
        ) as string,
      });
    }
    expect(await all()).toEqual([]);

    await call('chat', 'knowledge_save', { ...DOCUMENT, place: 'project' });
    await call('no-project', 'knowledge_save', {
      ...DOCUMENT,
      place: 'global',
    });

    expect((await all()).map(({ place }) => place)).toEqual([
      'global',
      'project:p1',
    ]);
  });

  it('leaves a Global document and another team’s under the same handle as they were', async () => {
    for (const place of ['global', 'team:team-b']) {
      await knowledge.create({
        place,
        handle: 'release-steps',
        title: 'Release steps',
        whenToRead: 'Cutting a release.',
        body: `Kept in ${place}.`,
      });
    }

    expect(
      await call('chat', 'knowledge_save', {
        handle: 'release-steps',
        rev: 1,
        edits: [{ find: 'Kept', replace: 'Changed' }],
        reason: 'r',
        team: 'team-a',
      }),
    ).toMatchObject({
      isError: true,
      text: expect.stringContaining(
        'NOT_FOUND: team team-a has no document release-steps',
      ) as string,
    });

    const created = await call('chat', 'knowledge_save', {
      ...DOCUMENT,
      team: 'team-a',
    });
    expect(created.text).toContain('Document: `release-steps-2`, rev 1');
    expect(await places()).toEqual([
      ['global', 'release-steps', 1, 'Kept in global.'],
      ['team:team-a', 'release-steps-2', 1, 'Tag first.'],
      ['team:team-b', 'release-steps', 1, 'Kept in team:team-b.'],
    ]);
  });

  it.each([
    [
      'an unknown team',
      { ...DOCUMENT, team: 'ghost' },
      'NO_TEAM: no team ghost',
    ],
    [
      'a team and a place that disagree',
      { ...DOCUMENT, team: 'team-a', place: 'global' },
      'INVALID_DOCUMENT: `team` files the document in that team',
    ],
    ['a team that is blank', { ...DOCUMENT, team: ' ' }, 'INVALID_ARGS'],
    [
      'a project beside the team',
      { ...DOCUMENT, team: 'team-a', project: 'p1' },
      'INVALID_ARGS',
    ],
  ])('refuses %s, and writes nothing anywhere', async (_, args, reason) => {
    expect(await call('chat', 'knowledge_save', args)).toMatchObject({
      isError: true,
      text: expect.stringContaining(reason) as string,
    });
    expect(await all()).toEqual([]);
  });

  it('answers a second identical save with the document it repeats, and refuses a change at a revision that moved', async () => {
    await call('chat', 'knowledge_save', { ...DOCUMENT, team: 'team-a' });

    expect(
      await call('chat', 'knowledge_save', { ...DOCUMENT, team: 'team-a' }),
    ).toEqual({
      isError: false,
      text: 'Already saved: `release-steps` (rev 1, team `team-a`) holds this text. Nothing new was written; use that handle.',
    });
    expect(
      (
        await call('chat', 'knowledge_save', {
          handle: 'release-steps',
          rev: 0,
          edits: [{ find: 'Tag', replace: 'Cut' }],
          reason: 'r',
          team: 'team-a',
        })
      ).text,
    ).toContain('Not saved: `release-steps` is at rev 1 now');
    expect(await places()).toEqual([
      ['team:team-a', 'release-steps', 1, 'Tag first.'],
    ]);
  });

  it('waits for the user under review, and the team’s runs read it once approved', async () => {
    agentWrites('review');

    const proposed = await call('chat', 'knowledge_save', {
      ...DOCUMENT,
      team: 'team-a',
    });
    expect(proposed.text).toContain(
      'Place: team `team-a`. Document: `release-steps`, rev 0, proposed.',
    );
    expect(
      (await call('run-a', 'knowledge_read', { handle: 'release-steps' }))
        .isError,
    ).toBe(true);

    const [document] = await all();
    const { revisions } = await knowledge.revisions(document?.id ?? '');
    await knowledge.approve(revisions[0]?.id ?? '');
    expect(
      (await call('run-a', 'knowledge_read', { handle: 'release-steps' })).text,
    ).toContain('written or approved by the user for this team');

    const change = await call('chat', 'knowledge_save', {
      handle: 'release-steps',
      rev: 1,
      edits: [{ find: 'Tag', replace: 'Cut' }],
      reason: 'r',
      team: 'team-a',
    });
    expect(change.text).toContain('still at rev 1, the change proposed.');
    expect(await places()).toEqual([
      ['team:team-a', 'release-steps', 1, 'Tag first.'],
    ]);
  });

  it('writes nothing while knowledge is off or read-only', async () => {
    agentWrites('off');
    expect(
      (await call('chat', 'knowledge_save', { ...DOCUMENT, team: 'team-a' }))
        .text,
    ).toContain('KNOWLEDGE_READ_ONLY');
    knowledge.setConfig({ enabled: false, agentWrites: 'direct' });
    expect(
      (await call('chat', 'knowledge_save', { ...DOCUMENT, team: 'team-a' }))
        .text,
    ).toContain('KNOWLEDGE_DISABLED');
    expect(await all()).toEqual([]);
  });

  it("describes `team` to a script of an ordinary chat, and not to a team member's", () => {
    const described = (gates: KnowledgeToolGates): string[] =>
      [...offeredFunctions(toolsOf(gates), CALL)].map(([name, fn]) =>
        describeFunction(name, fn),
      );

    for (const text of described(ordinaryChat())) {
      expect(text).toMatch(/team\?: string/);
    }
    for (const text of described(ownPlacesOnly())) {
      expect(text).not.toMatch(/team\?: string/);
    }
  });
});
