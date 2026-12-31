import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import type { ItemDao } from '../../agents/dao/item.dao';
import type { RunDao } from '../../agents/dao/run.dao';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import type { MemoryChangedEvent } from '../../memory/memory.types';
import type { MemoryService } from '../../memory/services/memory.service';
import { MemoryEventBus } from '../../memory/services/memory-events.bus';
import { PROJECT_INSTRUCTIONS_MAX } from '../../projects/projects.types';
import type { ProjectsService } from '../../projects/services/projects.service';
import type { UsageEventDao } from '../../stats/dao/usage-event.dao';
import type { TeamChangeService } from '../../teams/services/team-change.service';
import type { LessonProposalDao } from '../dao/lesson-proposal.dao';
import { LessonProposal } from '../entity/lesson-proposal.entity';
import { LESSON_PROPOSAL_STATUSES } from '../lessons.types';
import {
  LessonProposalService,
  moveUpOf,
  placesOf,
  ruleLine,
  withLessonLine,
} from './lesson-proposal.service';
import type { LessonRowWriter } from './lesson-row.writer';

const TARGET_PROJECT = { kind: 'memory', scope: 'project', type: 'feedback' };
const PROJECT = { id: 'p1', instructionBlocks: [], instructionsRevision: 4 };
const BODY_RULE =
  'Rerun a failing check only after changing what it exercises.';
const BODY_WHY = 'The same check was retried three times unchanged.';

const TITLE = "WHEN a check fails → DON'T retry it unchanged";

const FILED_ENTRY = {
  id: 'mem-7',
  title: TITLE,
  body: `${BODY_RULE}\n\nWhy: ${BODY_WHY}\n\nLesson from "Migrate the cache", message #7: “use pnpm not npm”`,
  handle: 'm7',
  rev: 3,
  status: 'active',
  type: 'feedback',
  projectId: 'p1',
  teamSlug: null,
};

function proposal(overrides: Partial<LessonProposal> = {}): LessonProposal {
  return Object.assign(new LessonProposal(), {
    id: 'lp-1',
    sourceRunId: 'src',
    sourceTitle: 'Migrate the cache',
    reflectionRunId: 'refl',
    segmentId: 'seg-1',
    projectId: 'p1',
    teamSlug: 'team-a',
    title: TITLE,
    rule: BODY_RULE,
    why: BODY_WHY,
    signalKind: 'error_then_success',
    evidenceSeq: 7,
    evidenceQuote: 'use pnpm not npm',
    target: JSON.stringify(TARGET_PROJECT),
    dedup: JSON.stringify({ verdict: 'new', handle: null }),
    status: 'proposed',
    rejectReason: null,
    resultRef: null,
    decidedAt: null,
    ...overrides,
  });
}

function applied(handle: string) {
  return { kind: 'applied', document: { handle }, created: true };
}

function build(
  row: LessonProposal | null,
  memoryOutcome: unknown = {
    kind: 'created',
    entry: { handle: 'm7', title: 'Saved' },
  },
  entry: Record<string, unknown> | null = FILED_ENTRY,
) {
  const em = {
    fork: () => em,
    flush: vi.fn(() => Promise.resolve()),
  } as unknown as EntityManager & { flush: ReturnType<typeof vi.fn> };
  const proposals = {
    getById: vi.fn(() => Promise.resolve(row)),
    list: vi.fn(() => Promise.resolve([] as LessonProposal[])),
    page: vi.fn(() => Promise.resolve([] as LessonProposal[])),
    countIn: vi.fn((_statuses: readonly string[]) => Promise.resolve(0)),
    countSaved: vi.fn((ids: readonly string[]) => Promise.resolve(ids.length)),
  };
  const runDao = {
    getById: vi.fn(() => Promise.resolve(null)),
    existingIds: vi.fn(() => Promise.resolve(new Set(['src']))),
  };
  const usage = {
    rowsByRuns: vi.fn(() => Promise.resolve([])),
  };
  const memory = {
    pendingLessonProposals: vi.fn(() => Promise.resolve(new Set<string>())),
    create: vi.fn(() => Promise.resolve(memoryOutcome)),
    list: vi.fn(() =>
      Promise.resolve({ memories: entry === null ? [] : [entry], next: null }),
    ),
    entryById: vi.fn(() => Promise.resolve(entry)),
    setStatus: vi.fn(() => Promise.resolve({ kind: 'changed' })),
    edit: vi.fn(() =>
      Promise.resolve({ kind: 'updated', entry: { handle: 'm7' } }),
    ),
    restoreText: vi.fn(() =>
      Promise.resolve({ kind: 'updated', entry: { handle: 'm7' } }),
    ),
    setIndexed: vi.fn(() =>
      Promise.resolve({ kind: 'changed', entry: { handle: 'm7' } }),
    ),
  };
  const rows = {
    write: vi.fn(() => Promise.resolve()),
  };
  const items = {
    getByRun: vi.fn((): Promise<{ kind: string; payload: string }[]> =>
      Promise.resolve([]),
    ),
    rowsOfKinds: vi.fn((): Promise<{ payload: string }[]> =>
      Promise.resolve([]),
    ),
  };
  const memoryEvents = new MemoryEventBus();
  const projects = {
    get: vi.fn(() => Promise.resolve(PROJECT)),
    update: vi.fn(() => Promise.resolve()),
  };
  const teamChange = {
    appendBlockLesson: vi.fn(() => Promise.resolve({ saved: true })),
    appendMemberLine: vi.fn(() => Promise.resolve({ saved: true })),
  };
  const knowledge = {
    create: vi.fn(() => Promise.resolve(applied('k-new'))),
    list: vi.fn(() => Promise.resolve({ documents: [] as { id: string }[] })),
    get: vi.fn(() => Promise.resolve(null)),
    edit: vi.fn(() => Promise.resolve(applied('k-1'))),
  };
  const service = new LessonProposalService(
    em,
    proposals as unknown as LessonProposalDao,
    runDao as unknown as RunDao,
    usage as unknown as UsageEventDao,
    memory as unknown as MemoryService,
    rows as unknown as LessonRowWriter,
    items as unknown as ItemDao,
    projects as unknown as ProjectsService,
    teamChange as unknown as TeamChangeService,
    knowledge as unknown as KnowledgeService,
    memoryEvents,
  );
  return {
    service,
    memoryEvents,
    em,
    proposals,
    runDao,
    usage,
    memory,
    rows,
    items,
    projects,
    teamChange,
    knowledge,
  };
}

describe('LessonProposalService.save', () => {
  it('writes a team knowledge lesson only into its team', async () => {
    const fixture = build(proposal());
    await fixture.service.save('lp-1', {
      target: { kind: 'knowledge', place: 'team', handle: null },
    });
    expect(fixture.knowledge.create).toHaveBeenCalledWith(
      expect.objectContaining({ place: 'team:team-a', body: BODY_RULE }),
      'lesson',
    );
  });
  it('keeps a repeated lesson out of any project block, including the preview', () => {
    const before = [{ id: 'rules', title: 'Rules', text: '* ' + BODY_RULE }];
    expect(withLessonLine(before, ruleLine(BODY_RULE))).toEqual(before);
  });
  it('does not rewrite a global entry when a project lesson is confirmed', async () => {
    const f = build(
      proposal({ dedup: JSON.stringify({ verdict: 'refines', handle: 'm7' }) }),
      undefined,
      { ...FILED_ENTRY, projectId: null },
    );
    await expect(f.service.updateRule('lp-1', {})).rejects.toMatchObject({
      errorCode: 'LESSON_DIFFERENT_SCOPE',
    });
    expect(f.memory.edit).not.toHaveBeenCalled();
  });
  it('binds an overlay lesson to the source project, team and selected reader', async () => {
    const f = build(proposal());
    await f.service.save('lp-1', {
      target: { kind: 'overlay_instructions', memberId: 'm' },
    });
    expect(f.teamChange.appendBlockLesson).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: 'team-a',
        projectId: 'p1',
        memberId: 'm',
      }),
    );
    expect(f.projects.update).not.toHaveBeenCalled();
  });
  it('writes the memory entry in the chosen scope, naming its thread and proposal', async () => {
    const row = proposal();
    const { service, memory, rows, em } = build(row);

    await service.save('lp-1', {});

    expect(memory.create).toHaveBeenCalledWith(
      {
        title: row.title,
        body: `${BODY_RULE}\n\nWhy: ${BODY_WHY}\n\nLesson from "Migrate the cache", message #7: “use pnpm not npm”`,
        type: 'feedback',
        projectId: 'p1',
        teamSlug: null,
      },
      { sourceRunId: 'src', proposalId: 'lp-1' },
    );
    expect(row).toMatchObject({
      status: 'saved',
      resultRef: 'm7',
      decidedAt: expect.any(Date),
    });
    expect(em.flush).toHaveBeenCalled();
    expect(rows.write).toHaveBeenCalledWith('src', {
      kind: 'lesson_outcome',
      payload: {
        proposalId: 'lp-1',
        status: 'saved',
        by: 'user',
        title: row.title,
        rule: BODY_RULE,
        target: TARGET_PROJECT,
        memoryHandle: 'm7',
        resultRef: 'm7',
        reason: null,
      },
    });
  });

  it.each([
    ['project', { projectId: 'p1', teamSlug: null }],
    ['team', { projectId: null, teamSlug: 'team-a' }],
    ['global', { projectId: null, teamSlug: null }],
  ] as const)(
    'files a %s lesson under that place only',
    async (scope, placed) => {
      const { service, memory } = build(
        proposal({
          target: JSON.stringify({ kind: 'memory', scope, type: 'project' }),
        }),
      );

      await service.save('lp-1', {});

      expect(memory.create).toHaveBeenCalledWith(
        expect.objectContaining(placed),
        expect.anything(),
      );
    },
  );

  it('saves the title and rule as the user edited them', async () => {
    const row = proposal();
    const { service, memory, rows } = build(row);

    const wire = await service.save('lp-1', {
      title: 'Check before retrying',
      rule: 'Change the check input before rerunning it.',
    });

    expect(memory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Check before retrying',
        body: `Change the check input before rerunning it.\n\nWhy: ${BODY_WHY}\n\nLesson from "Migrate the cache", message #7: “use pnpm not npm”`,
      }),
      expect.anything(),
    );
    expect(wire).toMatchObject({
      title: 'Check before retrying',
      rule: 'Change the check input before rerunning it.',
      status: 'saved',
      memoryHandle: 'm7',
    });
    expect(rows.write).toHaveBeenCalledWith(
      'src',
      expect.objectContaining({
        payload: expect.objectContaining({
          title: 'Check before retrying',
          rule: 'Change the check input before rerunning it.',
        }),
      }),
    );
  });

  it('files under the target chosen on save in place of the proposed one', async () => {
    const row = proposal();
    const { service, memory, rows } = build(row);

    await service.save('lp-1', {
      target: { kind: 'memory', scope: 'global', type: 'user' },
    });

    expect(memory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'user',
        projectId: null,
        teamSlug: null,
      }),
      expect.anything(),
    );
    expect(JSON.parse(row.target)).toEqual({
      kind: 'memory',
      scope: 'global',
      type: 'user',
    });
    expect(rows.write).toHaveBeenCalledWith(
      'src',
      expect.objectContaining({
        payload: expect.objectContaining({
          target: { kind: 'memory', scope: 'global', type: 'user' },
        }),
      }),
    );
  });

  it.each([
    ['refines', 'm12'],
    ['broken_again', 'm12'],
  ] as const)(
    'names the entry a %s lesson refines as not a duplicate, so the write goes through',
    async (verdict, handle) => {
      const row = proposal({
        dedup: JSON.stringify({ verdict, handle }),
      });
      const { service, memory } = build(row);

      await service.save('lp-1', {});

      expect(memory.create).toHaveBeenCalledWith(
        expect.objectContaining({ notDuplicateOf: ['m12'] }),
        expect.anything(),
      );
    },
  );

  it('adds the handles the user vouched for to the entry a refines lesson names', async () => {
    const row = proposal({
      dedup: JSON.stringify({ verdict: 'refines', handle: 'm12' }),
    });
    const { service, memory } = build(row);

    await service.save('lp-1', { notDuplicateOf: ['m30', 'm12'] });

    expect(memory.create).toHaveBeenCalledWith(
      expect.objectContaining({ notDuplicateOf: ['m12', 'm30'] }),
      expect.anything(),
    );
  });

  it('refuses a save that looks like another entry with 409 MEMORY_NEAR_DUPLICATE naming it, and leaves the lesson open', async () => {
    const row = proposal();
    const { service, rows } = build(row, {
      kind: 'near_duplicate',
      candidates: [{ handle: 'm30' }],
      pending: [],
      updatable: true,
    });

    await expect(service.save('lp-1', {})).rejects.toMatchObject({
      errorCode: 'MEMORY_NEAR_DUPLICATE',
      data: { description: 'similar entries exist: m30' },
    });
    expect(row.status).toBe('proposed');
    expect(rows.write).not.toHaveBeenCalled();
  });

  it('names no entry as not a duplicate for a new lesson', async () => {
    const { service, memory } = build(proposal());

    await service.save('lp-1', {});

    const [input] = memory.create.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ];
    expect(input).not.toHaveProperty('notDuplicateOf');
  });

  it('refuses a lesson that is already decided, writing nothing', async () => {
    const row = proposal({ status: 'rejected' });
    const { service, memory, rows, em } = build(row);

    await expect(service.save('lp-1', {})).rejects.toMatchObject({
      errorCode: 'LESSON_DECIDED',
    });
    expect(memory.create).not.toHaveBeenCalled();
    expect(em.flush).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
  });

  it.each([
    ['project', 'LESSON_NO_PROJECT', { projectId: null, teamSlug: 'team-a' }],
    ['team', 'LESSON_NO_TEAM', { projectId: 'p1', teamSlug: null }],
  ] as const)(
    'refuses a %s lesson its thread has no place for, and leaves the proposal open',
    async (scope, errorCode, places) => {
      const row = proposal({
        ...places,
        target: JSON.stringify({ kind: 'memory', scope, type: 'project' }),
      });
      const { service, memory, rows, em } = build(row);

      await expect(service.save('lp-1', {})).rejects.toMatchObject({
        errorCode,
      });
      expect(memory.create).not.toHaveBeenCalled();
      expect(em.flush).not.toHaveBeenCalled();
      expect(rows.write).not.toHaveBeenCalled();
      expect(row).toMatchObject({ status: 'proposed', resultRef: null });
    },
  );
});

describe('LessonProposalService.reject', () => {
  it('stores the reason and writes a rejected outcome beside the card', async () => {
    const row = proposal();
    const { service, memory, rows } = build(row);

    const wire = await service.reject('lp-1', { reason: 'Too narrow.' });

    expect(wire).toMatchObject({
      status: 'rejected',
      rejectReason: 'Too narrow.',
      decidedAt: expect.any(String),
    });
    expect(memory.create).not.toHaveBeenCalled();
    expect(rows.write).toHaveBeenCalledWith('src', {
      kind: 'lesson_outcome',
      payload: {
        proposalId: 'lp-1',
        status: 'rejected',
        by: 'user',
        title: row.title,
        rule: BODY_RULE,
        target: TARGET_PROJECT,
        memoryHandle: null,
        resultRef: null,
        reason: 'Too narrow.',
      },
    });
  });

  it('stores no reason when none is given', async () => {
    const row = proposal();
    const { service, rows } = build(row);

    await service.reject('lp-1', {});

    expect(row.rejectReason).toBeNull();
    expect(rows.write).toHaveBeenCalledWith(
      'src',
      expect.objectContaining({
        payload: expect.objectContaining({ reason: null }),
      }),
    );
  });
});

describe('LessonProposalService.reflectionFacts', () => {
  const REFLECTION = {
    id: 'refl',
    analysisPurpose: 'lessons',
    agentKind: 'claude',
    model: 'opus',
    effort: 'high',
    status: 'completed',
    createdAt: new Date('2026-11-12T10:00:00.000Z'),
  };

  it('sums the spend and time of the reflection over its usage rows', async () => {
    const { service, runDao, usage } = build(null);
    runDao.getById.mockResolvedValueOnce(REFLECTION as never);
    usage.rowsByRuns.mockResolvedValueOnce([
      { durationMs: 1200, costUsd: 0.5, inputTokens: 900, outputTokens: 100 },
      { durationMs: 300, costUsd: 0.25, inputTokens: null, outputTokens: null },
    ] as never);

    expect(await service.reflectionFacts('refl')).toEqual({
      reflectionRunId: 'refl',
      agentKind: 'claude',
      model: 'opus',
      effort: 'high',
      working: false,
      startedAt: '2026-11-12T10:00:00.000Z',
      durationMs: 1500,
      costUsd: 0.75,
      tokens: 1000,
    });
  });

  it('names the model the reflection was billed for, not the one it was configured with', async () => {
    const { service, runDao, items } = build(null);
    runDao.getById.mockResolvedValueOnce({
      ...REFLECTION,
      model: 'haiku',
    } as never);
    items.getByRun.mockResolvedValueOnce([
      { kind: 'message', payload: JSON.stringify({ text: 'hi' }) },
      {
        kind: 'turn_complete',
        payload: JSON.stringify({
          usage: {
            contextModel: 'claude-haiku-5-5',
            modelCosts: [{ model: 'claude-haiku-5-5', costUsd: 0.01 }],
          },
        }),
      },
    ]);

    expect((await service.reflectionFacts('refl')).model).toBe(
      'claude-haiku-5-5',
    );
  });

  it('answers a null cost when the CLI reported none, never zero', async () => {
    const { service, runDao, usage } = build(null);
    runDao.getById.mockResolvedValueOnce({
      ...REFLECTION,
      status: 'running',
    } as never);
    usage.rowsByRuns.mockResolvedValueOnce([
      { durationMs: 10, costUsd: null, inputTokens: null, outputTokens: null },
    ] as never);

    const facts = await service.reflectionFacts('refl');

    expect(facts).toMatchObject({ working: true, costUsd: null, tokens: null });
  });

  it('answers a not-found for a run that is no lessons reflection', async () => {
    const { service, runDao } = build(null);
    runDao.getById.mockResolvedValueOnce({
      ...REFLECTION,
      analysisPurpose: 'analysis',
    } as never);

    await expect(service.reflectionFacts('refl')).rejects.toMatchObject({
      errorCode: 'LESSONS_REFLECTION_NOT_FOUND',
    });
  });
});

describe('LessonProposalService.undo', () => {
  it('forgets the entry the lesson wrote as the user and marks the proposal undone', async () => {
    const row = proposal({ status: 'saved', resultRef: 'm7' });
    const { service, memory, rows, em } = build(row);

    const wire = await service.undo('lp-1');

    expect(memory.list).toHaveBeenCalledWith({ handle: 'm7', limit: 1 });
    expect(memory.setStatus).toHaveBeenCalledWith(
      { kind: 'user' },
      'mem-7',
      'forgotten',
    );
    expect(wire).toMatchObject({
      status: 'undone',
      memoryHandle: 'm7',
      decidedAt: expect.any(String),
    });
    expect(row.status).toBe('undone');
    expect(em.flush).toHaveBeenCalled();
    expect(rows.write).toHaveBeenCalledWith('src', {
      kind: 'lesson_outcome',
      payload: {
        proposalId: 'lp-1',
        status: 'undone',
        by: 'user',
        title: row.title,
        rule: BODY_RULE,
        target: TARGET_PROJECT,
        memoryHandle: 'm7',
        resultRef: 'm7',
        reason: null,
      },
    });
  });

  it('does not forget an entry that is already forgotten, and still marks the proposal undone', async () => {
    const row = proposal({ status: 'saved', resultRef: 'm7' });
    const { service, memory } = build(row, undefined, {
      ...FILED_ENTRY,
      status: 'forgotten',
    });

    await service.undo('lp-1');

    expect(memory.setStatus).not.toHaveBeenCalled();
    expect(row.status).toBe('undone');
  });
});

describe('LessonProposalService.edit', () => {
  it('rewrites the entry at the rev it was read at, as the user', async () => {
    const row = proposal({ status: 'saved', resultRef: 'm7' });
    const { service, memory, rows } = build(row);

    const wire = await service.edit('lp-1', {
      title: 'Check before retrying',
      rule: 'Change the input first.',
    });

    expect(memory.edit).toHaveBeenCalledWith('mem-7', {
      rev: 3,
      title: 'Check before retrying',
      body: `Change the input first.\n\nWhy: ${BODY_WHY}\n\nLesson from "Migrate the cache", message #7: “use pnpm not npm”`,
      type: 'feedback',
      projectId: 'p1',
      teamSlug: null,
    });
    expect(wire).toMatchObject({
      title: 'Check before retrying',
      rule: 'Change the input first.',
      status: 'saved',
    });
    expect(rows.write).toHaveBeenCalledWith('src', {
      kind: 'lesson_outcome',
      payload: expect.objectContaining({
        status: 'saved',
        by: 'user',
        title: 'Check before retrying',
        rule: 'Change the input first.',
        memoryHandle: 'm7',
      }),
    });
  });

  it('passes the handles the user vouched for to the edit', async () => {
    const row = proposal({ status: 'saved', resultRef: 'm7' });
    const { service, memory } = build(row);

    await service.edit('lp-1', {
      title: 't',
      rule: 'r',
      notDuplicateOf: ['m30'],
    });

    expect(memory.edit).toHaveBeenCalledWith(
      'mem-7',
      expect.objectContaining({ notDuplicateOf: ['m30'] }),
    );
  });

  it('refuses an edit that looks like another entry with 409 MEMORY_NEAR_DUPLICATE, recording nothing', async () => {
    const row = proposal({ status: 'saved', resultRef: 'm7' });
    const { service, memory, rows } = build(row);
    memory.edit.mockResolvedValueOnce({
      kind: 'near_duplicate',
      candidates: [{ handle: 'm30' }],
      pending: [],
      updatable: true,
    } as never);

    await expect(
      service.edit('lp-1', { title: 't', rule: 'r' }),
    ).rejects.toMatchObject({
      errorCode: 'MEMORY_NEAR_DUPLICATE',
      data: { description: 'similar entries exist: m30' },
    });
    expect(row.title).not.toBe('t');
    expect(rows.write).not.toHaveBeenCalled();
  });

  it('refuses to put the lesson’s old text over a note improved since, writing nothing', async () => {
    const row = proposal({ status: 'saved', resultRef: 'm7' });
    const { service, memory, rows } = build(row, undefined, {
      ...FILED_ENTRY,
      body: 'A better rule, written in Settings.',
    });

    await expect(
      service.edit('lp-1', { title: 't', rule: 'r' }),
    ).rejects.toMatchObject({ errorCode: 'LESSON_ENTRY_CHANGED' });
    expect(memory.edit).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
  });

  it('refuses when the entry is forgotten, writing nothing', async () => {
    const row = proposal({ status: 'saved', resultRef: 'm7' });
    const { service, memory, rows } = build(row, undefined, {
      ...FILED_ENTRY,
      status: 'forgotten',
    });

    await expect(
      service.edit('lp-1', { title: 't', rule: 'r' }),
    ).rejects.toMatchObject({ errorCode: 'LESSON_ENTRY_GONE' });
    expect(memory.edit).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
  });
});

describe('LessonProposalService.approve', () => {
  it('sets the entry active as the user and writes a user-approved saved outcome', async () => {
    const row = proposal({ status: 'saved', resultRef: 'm7' });
    const { service, memory, rows } = build(row, undefined, {
      ...FILED_ENTRY,
      status: 'pending',
    });

    const wire = await service.approve('lp-1');

    expect(memory.setStatus).toHaveBeenCalledWith(
      { kind: 'user' },
      'mem-7',
      'active',
    );
    expect(wire.status).toBe('saved');
    expect(rows.write).toHaveBeenCalledWith('src', {
      kind: 'lesson_outcome',
      payload: expect.objectContaining({
        status: 'saved',
        by: 'user',
        memoryHandle: 'm7',
      }),
    });
  });

  it('refuses when the entry is gone, writing nothing', async () => {
    const row = proposal({ status: 'saved', resultRef: 'm7' });
    const { service, memory, rows } = build(row, undefined, null);

    await expect(service.approve('lp-1')).rejects.toMatchObject({
      errorCode: 'LESSON_ENTRY_GONE',
    });
    expect(memory.setStatus).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
  });
});

describe('LessonProposalService after a change made in the memory itself', () => {
  const CHANGE: MemoryChangedEvent = {
    memoryId: 'mem-7',
    change: 'approved',
    status: 'active',
    projectId: 'p1',
    teamSlug: null,
  };

  function waiting(entry: Record<string, unknown>, newest = 'pending') {
    const fixture = build(
      proposal({ status: 'saved', resultRef: 'm7' }),
      undefined,
      { ...FILED_ENTRY, ...entry },
    );
    fixture.proposals.list.mockResolvedValue([
      proposal({ status: 'saved', resultRef: 'm7' }),
      proposal({ id: 'lp-other', status: 'saved', resultRef: 'm9' }),
    ]);
    fixture.items.rowsOfKinds.mockResolvedValue(
      ['pending', newest].map((status) => ({
        payload: JSON.stringify({ proposalId: 'lp-1', status }),
      })),
    );
    fixture.service.onModuleInit();
    return fixture;
  }

  it.each([
    ['approved', 'active', 'saved'],
    ['forgotten', 'forgotten', 'undone'],
  ] as const)(
    'settles a lesson still waiting on its card once its note was %s there',
    async (change, status, outcome) => {
      const { service, memoryEvents, rows } = waiting({ status });

      memoryEvents.publish({ ...CHANGE, change, status });
      await service.followed();
      service.onModuleDestroy();

      expect(rows.write).toHaveBeenCalledTimes(1);
      expect(rows.write).toHaveBeenCalledWith('src', {
        kind: 'lesson_outcome',
        payload: expect.objectContaining({
          proposalId: 'lp-1',
          status: outcome,
        }),
      });
    },
  );

  it('settles it after a bulk forget too, and leaves one its card already settled', async () => {
    const bulk = { ...CHANGE, memoryId: null, change: 'bulk' as const };
    const open = waiting({ status: 'forgotten' });
    open.proposals.list.mockResolvedValue([
      proposal({ status: 'saved', resultRef: 'm7' }),
    ]);
    const settled = waiting({ status: 'forgotten' }, 'saved');

    for (const { service, memoryEvents } of [open, settled]) {
      memoryEvents.publish({ ...bulk, status: 'forgotten' });
      await service.followed();
      service.onModuleDestroy();
    }

    expect(open.rows.write).toHaveBeenCalledTimes(1);
    expect(settled.rows.write).not.toHaveBeenCalled();
  });

  it('writes one outcome, not two, for Approve pressed on the card', async () => {
    const { service, memory, memoryEvents, rows } = waiting({
      status: 'active',
    });
    memory.setStatus.mockImplementation(() => {
      memoryEvents.publish(CHANGE);
      return Promise.resolve({ kind: 'changed' });
    });

    await service.approve('lp-1');
    await service.followed();
    service.onModuleDestroy();

    expect(rows.write).toHaveBeenCalledTimes(1);
  });
});

describe.each(['undo', 'edit', 'approve'] as const)(
  'LessonProposalService.%s on a lesson that is not saved',
  (action) => {
    it.each(['proposed', 'rejected', 'undone'] as const)(
      'refuses a %s lesson with LESSON_NOT_FILED, touching nothing',
      async (status) => {
        const row = proposal({ status, resultRef: null });
        const { service, memory, rows, em } = build(row);
        const call =
          action === 'edit'
            ? service.edit('lp-1', { title: 't', rule: 'r' })
            : service[action]('lp-1');

        await expect(call).rejects.toMatchObject({
          errorCode: 'LESSON_NOT_FILED',
        });
        expect(memory.setStatus).not.toHaveBeenCalled();
        expect(memory.edit).not.toHaveBeenCalled();
        expect(rows.write).not.toHaveBeenCalled();
        expect(em.flush).not.toHaveBeenCalled();
        expect(row.status).toBe(status);
      },
    );
  },
);

const PROJECT_TARGET = { kind: 'project_instructions' } as const;
const MEMBER_TARGET = { kind: 'member_instructions', memberId: 'builder' };
const KNOWLEDGE_NEW = { kind: 'knowledge', handle: null } as const;

describe('LessonProposalService.save into project instructions', () => {
  it('appends one line to a new Lessons block at the revision it read, logged as a lesson of its thread', async () => {
    const row = proposal({ target: JSON.stringify(PROJECT_TARGET) });
    const { service, projects, rows } = build(row);
    projects.get.mockResolvedValueOnce({
      id: 'p1',
      instructionBlocks: [{ id: 'notes', title: 'Notes', text: 'Use pnpm.' }],
      instructionsRevision: 4,
    } as never);

    const wire = await service.save('lp-1', {});

    expect(projects.update).toHaveBeenCalledWith(
      'p1',
      {
        instructionBlocks: [
          { id: 'notes', title: 'Notes', text: 'Use pnpm.' },
          { id: 'lessons', title: 'Lessons', text: `- ${BODY_RULE}` },
        ],
        expectedInstructionsRevision: 4,
      },
      {
        source: 'lesson',
        recommendationIds: [],
        chatRunId: 'src',
        cardSeq: null,
      },
    );
    expect(wire).toMatchObject({
      status: 'saved',
      target: PROJECT_TARGET,
      resultRef: 'p1',
      memoryHandle: null,
    });
    expect(rows.write).toHaveBeenCalledWith('src', {
      kind: 'lesson_outcome',
      payload: {
        proposalId: 'lp-1',
        status: 'saved',
        by: 'user',
        title: row.title,
        rule: BODY_RULE,
        target: PROJECT_TARGET,
        memoryHandle: null,
        resultRef: 'p1',
        reason: null,
      },
    });
  });

  it('appends to the lines the Lessons block already holds', async () => {
    const { service, projects } = build(
      proposal({ target: JSON.stringify(PROJECT_TARGET) }),
    );
    projects.get.mockResolvedValueOnce({
      id: 'p1',
      instructionBlocks: [
        { id: 'lessons', title: 'Lessons', text: '- Old rule.' },
      ],
      instructionsRevision: 7,
    } as never);

    await service.save('lp-1', {});

    expect(projects.update).toHaveBeenCalledWith(
      'p1',
      {
        instructionBlocks: [
          {
            id: 'lessons',
            title: 'Lessons',
            text: `- Old rule.\n- ${BODY_RULE}`,
          },
        ],
        expectedInstructionsRevision: 7,
      },
      expect.objectContaining({ source: 'lesson' }),
    );
  });

  it('refuses instructions that would run past the limit, with 409 LESSON_INSTRUCTIONS_TOO_LONG, writing no update', async () => {
    const row = proposal({ target: JSON.stringify(PROJECT_TARGET) });
    const { service, projects, rows } = build(row);
    projects.get.mockResolvedValueOnce({
      id: 'p1',
      instructionBlocks: [
        {
          id: 'notes',
          title: 'Notes',
          text: 'a'.repeat(PROJECT_INSTRUCTIONS_MAX),
        },
      ],
      instructionsRevision: 4,
    } as never);

    await expect(service.save('lp-1', {})).rejects.toMatchObject({
      errorCode: 'LESSON_INSTRUCTIONS_TOO_LONG',
    });
    expect(projects.update).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
    expect(row).toMatchObject({ status: 'proposed', resultRef: null });
  });
});

describe('LessonProposalService instructions room', () => {
  it("states how long a waiting lesson's project instructions would be with its line, reading each project once", async () => {
    const first = proposal({ id: 'lp-1' });
    const second = proposal({ id: 'lp-2', rule: 'Two.' });
    const { service, proposals, projects } = build(null);
    proposals.list.mockResolvedValueOnce([first, second]);
    projects.get.mockResolvedValue({
      id: 'p1',
      instructionBlocks: [{ id: 'notes', title: 'Notes', text: 'Use pnpm.' }],
      instructionsRevision: 1,
    } as never);

    const wires = await service.list({ status: 'proposed' });

    expect(wires.map((wire) => wire.instructionsRoom)).toEqual([
      {
        maxChars: PROJECT_INSTRUCTIONS_MAX,
        charsWithLesson: `Use pnpm.\n\n- ${BODY_RULE}`.length,
      },
      {
        maxChars: PROJECT_INSTRUCTIONS_MAX,
        charsWithLesson: 'Use pnpm.\n\n- Two.'.length,
      },
    ]);
    expect(projects.get).toHaveBeenCalledTimes(1);
  });

  it('states nothing for a decided lesson, one whose thread has no project, or a project that cannot be read', async () => {
    const decided = proposal({ id: 'lp-1', status: 'saved' });
    const loose = proposal({
      id: 'lp-2',
      projectId: null,
      places: JSON.stringify({
        project: false,
        team: false,
        projectId: null,
        members: [],
      }),
    });
    const gone = proposal({ id: 'lp-3', projectId: 'p-gone' });
    const { service, proposals, projects } = build(null);
    proposals.list.mockResolvedValueOnce([decided, loose, gone]);
    projects.get.mockRejectedValue(new Error('PROJECT_NOT_FOUND'));

    const wires = await service.list({ status: 'proposed' });

    expect(wires.map((wire) => wire.instructionsRoom)).toEqual([
      null,
      null,
      null,
    ]);
    expect(projects.get).toHaveBeenCalledTimes(1);
    expect(projects.get).toHaveBeenCalledWith('p-gone');
  });
});

describe('LessonProposalService decisions', () => {
  it('refuses a second press while the first still writes, so the rule is appended once', async () => {
    const row = proposal({ target: JSON.stringify(PROJECT_TARGET) });
    const { service, projects } = build(row);
    let release: () => void = () => undefined;
    projects.update.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );

    const first = service.save('lp-1', {});
    await vi.waitFor(() => expect(projects.update).toHaveBeenCalled());
    await expect(service.save('lp-1', {})).rejects.toMatchObject({
      errorCode: 'LESSON_DECIDING',
    });
    release();
    await first;

    expect(projects.update).toHaveBeenCalledTimes(1);
  });

  it('refuses a rule with invisible characters before writing anything', async () => {
    const row = proposal({ target: JSON.stringify(PROJECT_TARGET) });
    const { service, projects, rows } = build(row);

    await expect(
      service.save('lp-1', { rule: 'Run pnpm​ test first' }),
    ).rejects.toMatchObject({ errorCode: 'LESSON_HIDDEN_TEXT' });
    expect(projects.update).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
  });
});

describe('LessonProposalService.save into member instructions', () => {
  it("appends the rule as one line to the member's instructions in the library team, logged as a lesson of its thread", async () => {
    const row = proposal({
      teamSlug: 'team-a',
      target: JSON.stringify(MEMBER_TARGET),
    });
    const { service, teamChange, rows } = build(row);

    await service.save('lp-1', {});

    expect(teamChange.appendMemberLine).toHaveBeenCalledWith({
      slug: 'team-a',
      memberId: 'builder',
      line: `- ${BODY_RULE}`,
      proposalId: 'lp-1',
      sourceRunId: 'src',
      summary: `Lesson for builder: ${row.title}`,
    });
    expect(rows.write).toHaveBeenCalledWith('src', {
      kind: 'lesson_outcome',
      payload: expect.objectContaining({
        status: 'saved',
        target: MEMBER_TARGET,
        memoryHandle: null,
        resultRef: 'team-a',
      }),
    });
  });

  it('refuses a member the library team no longer has, with 409 LESSON_MEMBER_GONE, and leaves the proposal open', async () => {
    const row = proposal({
      teamSlug: 'team-a',
      target: JSON.stringify(MEMBER_TARGET),
    });
    const { service, teamChange, rows } = build(row);
    teamChange.appendMemberLine.mockResolvedValueOnce({
      saved: false,
      error: 'MEMBER_GONE',
      message: "the team 'team-a' no longer has the member 'builder'",
    } as never);

    await expect(service.save('lp-1', {})).rejects.toMatchObject({
      errorCode: 'LESSON_MEMBER_GONE',
    });
    expect(row).toMatchObject({ status: 'proposed', resultRef: null });
    expect(rows.write).not.toHaveBeenCalled();
  });
});

describe('LessonProposalService.save into knowledge', () => {
  it("files a new document in the project's place when the lesson names none", async () => {
    const row = proposal({ target: JSON.stringify(KNOWLEDGE_NEW) });
    const { service, knowledge, rows } = build(row);

    await service.save('lp-1', {});

    expect(knowledge.create).toHaveBeenCalledWith(
      expect.objectContaining({
        place: 'project:p1',
        title: row.title,
        body: expect.stringContaining(BODY_RULE),
      }),
      'lesson',
    );
    expect(rows.write).toHaveBeenCalledWith('src', {
      kind: 'lesson_outcome',
      payload: expect.objectContaining({
        status: 'saved',
        target: KNOWLEDGE_NEW,
        memoryHandle: null,
        resultRef: 'k-new',
      }),
    });
  });

  it('appends the lesson as a section to the document it names, at the revision it reads', async () => {
    const row = proposal({
      target: JSON.stringify({ kind: 'knowledge', handle: 'k-1' }),
    });
    const { service, knowledge } = build(row);
    knowledge.list.mockResolvedValueOnce({
      documents: [{ id: 'kd-1' }],
    });
    knowledge.get.mockResolvedValueOnce({
      id: 'kd-1',
      handle: 'k-1',
      rev: 7,
      title: 'Cache procedure',
      whenToRead: 'When migrating the cache',
      body: 'Step one.',
    } as never);

    const wire = await service.save('lp-1', {});

    expect(knowledge.list).toHaveBeenCalledWith({
      place: ['project:p1'],
      handle: 'k-1',
      status: 'active',
      limit: 1,
    });
    expect(knowledge.edit).toHaveBeenCalledWith('kd-1', {
      rev: 7,
      title: 'Cache procedure',
      whenToRead: 'When migrating the cache',
      body: `Step one.\n\n## ${row.title}\n\n${BODY_RULE}\n\nWhy: ${BODY_WHY}\n\nLesson from "Migrate the cache", message #7: “use pnpm not npm”\n`,
    });
    expect(wire).toMatchObject({ status: 'saved', resultRef: 'k-1' });
  });

  it('refuses a document that is gone, with 409 LESSON_DOCUMENT_GONE, writing nothing', async () => {
    const row = proposal({
      target: JSON.stringify({ kind: 'knowledge', handle: 'k-gone' }),
    });
    const { service, knowledge, rows } = build(row);

    await expect(service.save('lp-1', {})).rejects.toMatchObject({
      errorCode: 'LESSON_DOCUMENT_GONE',
    });
    expect(knowledge.edit).not.toHaveBeenCalled();
    expect(row).toMatchObject({ status: 'proposed', resultRef: null });
    expect(rows.write).not.toHaveBeenCalled();
  });

  it("passes on the knowledge store's refusal under a lesson code, leaving the lesson open", async () => {
    const row = proposal({ target: JSON.stringify(KNOWLEDGE_NEW) });
    const { service, knowledge, rows } = build(row);
    knowledge.create.mockResolvedValueOnce({
      kind: 'refused',
      code: 'INVALID_DOCUMENT',
      reason: 'the body is too long',
    } as never);

    await expect(service.save('lp-1', {})).rejects.toMatchObject({
      errorCode: 'LESSON_INVALID_DOCUMENT',
    });
    expect(row).toMatchObject({ status: 'proposed', resultRef: null });
    expect(rows.write).not.toHaveBeenCalled();
  });

  it('refuses a document that changed while the lesson was saved, with 409 LESSON_DOCUMENT_CHANGED', async () => {
    const row = proposal({
      target: JSON.stringify({ kind: 'knowledge', handle: 'k-1' }),
    });
    const { service, knowledge, rows } = build(row);
    const document = {
      id: 'kd-1',
      handle: 'k-1',
      rev: 7,
      title: 'Cache procedure',
      whenToRead: 'When migrating the cache',
      body: 'Step one.',
    };
    knowledge.list.mockResolvedValueOnce({
      documents: [{ id: 'kd-1' }],
    });
    knowledge.get.mockResolvedValueOnce(document as never);
    knowledge.edit.mockResolvedValueOnce({
      kind: 'stale',
      current: document,
    } as never);

    await expect(service.save('lp-1', {})).rejects.toMatchObject({
      errorCode: 'LESSON_DOCUMENT_CHANGED',
    });
    expect(row).toMatchObject({ status: 'proposed', resultRef: null });
    expect(rows.write).not.toHaveBeenCalled();
  });
});

describe('LessonProposalService.updateRule', () => {
  it('rewrites the entry a refines lesson names, at the rev it reads, as the user, and records the save under that entry', async () => {
    const row = proposal({
      dedup: JSON.stringify({ verdict: 'refines', handle: 'm7' }),
    });
    const { service, memory, rows } = build(row);

    const wire = await service.updateRule('lp-1', {
      rule: 'Change the input first.',
    });

    expect(memory.edit).toHaveBeenCalledWith('mem-7', {
      rev: 3,
      title: row.title,
      body: `Change the input first.\n\nWhy: ${BODY_WHY}\n\nLesson from "Migrate the cache", message #7: “use pnpm not npm”`,
      type: 'feedback',
      projectId: 'p1',
      teamSlug: null,
    });
    expect(wire).toMatchObject({
      status: 'saved',
      memoryHandle: 'm7',
      resultRef: 'm7',
    });
    expect(rows.write).toHaveBeenCalledWith(
      'src',
      expect.objectContaining({
        payload: expect.objectContaining({
          status: 'saved',
          memoryHandle: 'm7',
          resultRef: 'm7',
        }),
      }),
    );
  });

  it('passes the handles the user vouched for to the edit of the refined entry', async () => {
    const row = proposal({
      dedup: JSON.stringify({ verdict: 'refines', handle: 'm7' }),
    });
    const { service, memory } = build(row);

    await service.updateRule('lp-1', { notDuplicateOf: ['m30'] });

    expect(memory.edit).toHaveBeenCalledWith(
      'mem-7',
      expect.objectContaining({ notDuplicateOf: ['m30'] }),
    );
  });

  it('refuses Update rule whose text looks like another entry with 409 MEMORY_NEAR_DUPLICATE naming it, leaving the lesson open', async () => {
    const row = proposal({
      dedup: JSON.stringify({ verdict: 'refines', handle: 'm7' }),
    });
    const { service, memory, rows } = build(row);
    memory.edit.mockResolvedValueOnce({
      kind: 'near_duplicate',
      candidates: [{ handle: 'm30' }],
      pending: [],
      updatable: true,
    } as never);

    await expect(service.updateRule('lp-1', {})).rejects.toMatchObject({
      errorCode: 'MEMORY_NEAR_DUPLICATE',
      data: { description: 'similar entries exist: m30' },
    });
    expect(row.status).toBe('proposed');
    expect(rows.write).not.toHaveBeenCalled();
  });

  it('refuses Update rule when the refined entry was forgotten, with 409 LESSON_ENTRY_GONE, leaving the lesson open', async () => {
    const row = proposal({
      dedup: JSON.stringify({ verdict: 'refines', handle: 'm7' }),
    });
    const { service, memory, rows } = build(row, undefined, {
      ...FILED_ENTRY,
      status: 'forgotten',
    });

    await expect(service.updateRule('lp-1', {})).rejects.toMatchObject({
      errorCode: 'LESSON_ENTRY_GONE',
    });
    expect(memory.edit).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
    expect(row.status).toBe('proposed');
  });

  it('keeps Undo off the entry an Update rule changed: that entry was not written by the lesson', async () => {
    const row = proposal({
      dedup: JSON.stringify({ verdict: 'refines', handle: 'm7' }),
    });
    const { service, memory } = build(row);
    await service.updateRule('lp-1', {});

    await expect(service.undo('lp-1')).rejects.toMatchObject({
      errorCode: 'LESSON_NOT_FILED',
    });
    expect(memory.setStatus).not.toHaveBeenCalled();
  });

  it('refuses Update rule on a new lesson with 409 LESSON_NOT_A_REFINEMENT, touching nothing', async () => {
    const { service, memory, rows } = build(proposal());

    await expect(
      service.updateRule('lp-1', { rule: 'Change the input first.' }),
    ).rejects.toMatchObject({ errorCode: 'LESSON_NOT_A_REFINEMENT' });
    expect(memory.edit).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
  });
});

describe('LessonProposalService.moveUp', () => {
  const BROKEN_AGAIN = JSON.stringify({
    verdict: 'broken_again',
    handle: 'm7',
  });

  it('approves the entry a rule broken again names into the memory index, as the user, even when the thread has a project', async () => {
    const row = proposal({ dedup: BROKEN_AGAIN });
    const { service, memory, projects, rows } = build(row, undefined, {
      ...FILED_ENTRY,
      indexed: false,
    });

    const wire = await service.moveUp('lp-1');

    expect(memory.setStatus).toHaveBeenCalledWith(
      { kind: 'user' },
      'mem-7',
      'active',
    );
    expect(projects.update).not.toHaveBeenCalled();
    expect(rows.write).toHaveBeenCalledWith(
      'src',
      expect.objectContaining({
        payload: expect.objectContaining({
          status: 'saved',
          memoryHandle: 'm7',
        }),
      }),
    );
    expect(wire).toMatchObject({ status: 'saved', resultRef: 'm7' });
  });

  it('refuses to move up an entry already in every chat’s index, with 409 LESSON_ALREADY_INDEXED, touching nothing', async () => {
    const row = proposal({ dedup: BROKEN_AGAIN });
    const { service, memory, projects, rows } = build(row, undefined, {
      ...FILED_ENTRY,
      indexed: true,
    });

    await expect(service.moveUp('lp-1')).rejects.toMatchObject({
      errorCode: 'LESSON_ALREADY_INDEXED',
    });
    expect(memory.setStatus).not.toHaveBeenCalled();
    expect(projects.update).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
  });

  it('refuses to move up a lesson whose rule was not broken again, with 409 LESSON_NOT_BROKEN_AGAIN, touching nothing', async () => {
    const { service, memory, projects, rows } = build(proposal());

    await expect(service.moveUp('lp-1')).rejects.toMatchObject({
      errorCode: 'LESSON_NOT_BROKEN_AGAIN',
    });
    expect(projects.update).not.toHaveBeenCalled();
    expect(memory.setStatus).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
  });
});

describe('LessonProposalService.history', () => {
  it('answers one page, the cursor of the next and the counts of every lesson, one saved to memory pending review counted as waiting', async () => {
    const { service, proposals, memory } = build(null);
    memory.pendingLessonProposals.mockResolvedValue(
      new Set(['lp-7', 'lp-8', 'lp-9']),
    );
    proposals.page.mockResolvedValueOnce([
      proposal({ id: 'lp-3', createdAt: new Date(3_000) }),
      proposal({ id: 'lp-2', status: 'saved', createdAt: new Date(2_000) }),
      proposal({ id: 'lp-1', status: 'rejected', createdAt: new Date(1_000) }),
    ]);
    proposals.countIn.mockImplementation((statuses: readonly string[]) =>
      Promise.resolve(
        statuses.length === LESSON_PROPOSAL_STATUSES.length
          ? 50
          : statuses.includes('saved')
            ? 40
            : statuses.includes('proposed')
              ? 2
              : statuses.includes('checking')
                ? 1
                : 7,
      ),
    );

    const page = await service.history({ limit: 2 });

    expect(proposals.page).toHaveBeenCalledWith(null, 3, expect.anything());
    expect(page.proposals.map((wire) => wire.id)).toEqual(['lp-3', 'lp-2']);
    expect(page.nextBefore).toBe(`${new Date(2_000).toISOString()}~lp-2`);
    expect(page.counts).toEqual({
      total: 50,
      saved: 37,
      waiting: 5,
      checking: 1,
      notSaved: 7,
    });
    expect(proposals.countIn).toHaveBeenCalledWith(
      ['proposed', 'check_failed'],
      expect.anything(),
    );
    expect(proposals.countIn).toHaveBeenCalledWith(
      ['checking'],
      expect.anything(),
    );
    expect(proposals.countIn).toHaveBeenCalledWith(
      ['skipped_duplicate', 'undone', 'dropped_by_check', 'rejected', 'failed'],
      expect.anything(),
    );
  });

  it('reads on from the cursor it handed out, and ends with no cursor on the last page', async () => {
    const { service, proposals } = build(null);
    proposals.page.mockResolvedValueOnce([proposal({ id: 'lp-1' })]);

    const page = await service.history({
      limit: 2,
      before: `${new Date(2_000).toISOString()}~lp-2`,
    });

    expect(proposals.page).toHaveBeenCalledWith(
      { createdAt: new Date(2_000), id: 'lp-2' },
      3,
      expect.anything(),
    );
    expect(page.nextBefore).toBeNull();
  });

  it('refuses a cursor it never handed out, with 400 LESSON_HISTORY_BAD_CURSOR', async () => {
    const { service, proposals } = build(null);

    await expect(
      service.history({ limit: 2, before: 'not-a-cursor' }),
    ).rejects.toMatchObject({ errorCode: 'LESSON_HISTORY_BAD_CURSOR' });
    expect(proposals.page).not.toHaveBeenCalled();
  });
});

describe('LessonProposalService.list', () => {
  it("answers the proposals of the statuses named, and says whether each one's thread still exists", async () => {
    const kept = proposal({ id: 'lp-kept', sourceRunId: 'src' });
    const orphan = proposal({
      id: 'lp-orphan',
      sourceRunId: 'gone',
      status: 'check_failed',
    });
    const { service, proposals, runDao } = build(null);
    proposals.list.mockResolvedValueOnce([kept, orphan]);

    const wires = await service.list({ status: 'proposed,check_failed' });

    expect(proposals.list).toHaveBeenCalledWith(
      { statuses: ['proposed', 'check_failed'], sourceRunId: undefined },
      expect.anything(),
    );
    expect(runDao.existingIds).toHaveBeenCalledWith(
      ['src', 'gone'],
      expect.anything(),
    );
    expect(wires.map((wire) => [wire.id, wire.sourceExists])).toEqual([
      ['lp-kept', true],
      ['lp-orphan', false],
    ]);
  });

  it('offers Move up only while the entry a rule broken again names is outside the index', async () => {
    const broken = JSON.stringify({ verdict: 'broken_again', handle: 'm7' });
    const outside = build(null, undefined, { ...FILED_ENTRY, indexed: false });
    outside.proposals.list.mockResolvedValueOnce([proposal({ dedup: broken })]);
    const inside = build(null, undefined, { ...FILED_ENTRY, indexed: true });
    inside.proposals.list.mockResolvedValueOnce([proposal({ dedup: broken })]);

    const [offered] = await outside.service.list({});
    const [withheld] = await inside.service.list({});

    expect(offered!.moveUp).toBe('memory_index');
    expect(withheld!.moveUp).toBeNull();
  });

  it('marks undoable only a lesson saved to memory as an entry of its own', async () => {
    const own = proposal({ id: 'lp-own', status: 'saved', resultRef: 'm9' });
    const changedExisting = proposal({
      id: 'lp-refined',
      status: 'saved',
      resultRef: 'm7',
      dedup: JSON.stringify({ verdict: 'refines', handle: 'm7' }),
    });
    const elsewhere = proposal({
      id: 'lp-project',
      status: 'saved',
      resultRef: 'p1',
      target: JSON.stringify(PROJECT_TARGET),
    });
    const waiting = proposal({ id: 'lp-waiting' });
    const { service, proposals } = build(null);
    proposals.list.mockResolvedValueOnce([
      own,
      changedExisting,
      elsewhere,
      waiting,
    ]);

    const wires = await service.list({});

    expect(wires.map((wire) => [wire.id, wire.undoable])).toEqual([
      ['lp-own', true],
      ['lp-refined', false],
      ['lp-project', false],
      ['lp-waiting', false],
    ]);
  });

  it('is not undoable once its note was forgotten or deleted, so it is not listed as saved to memory', async () => {
    const own = proposal({ status: 'saved', resultRef: 'm7' });
    for (const entry of [{ ...FILED_ENTRY, status: 'forgotten' }, null]) {
      const { service, proposals } = build(null, undefined, entry);
      proposals.list.mockResolvedValueOnce([own]);

      const [wire] = await service.list({});

      expect(wire!.undoable).toBe(false);
    }
  });

  it('marks a saved lesson whose own entry still waits for review, and only that one', async () => {
    const own = proposal({ id: 'lp-own', status: 'saved', resultRef: 'm7' });
    const waiting = proposal({ id: 'lp-waiting' });
    const pending = build(null, undefined, {
      ...FILED_ENTRY,
      status: 'pending',
    });
    pending.proposals.list.mockResolvedValueOnce([own, waiting]);
    const active = build(null);
    active.proposals.list.mockResolvedValueOnce([own]);

    const pendingWires = await pending.service.list({});
    const [activeWire] = await active.service.list({});

    expect(pendingWires.map((wire) => [wire.id, wire.memoryPending])).toEqual([
      ['lp-own', true],
      ['lp-waiting', false],
    ]);
    expect(activeWire!.memoryPending).toBe(false);
  });

  it('drops a status name it does not know, and filters by no status when none is named', async () => {
    const { service, proposals } = build(null);

    await service.list({ status: 'proposed,bogus' });
    expect(proposals.list).toHaveBeenLastCalledWith(
      { statuses: ['proposed'], sourceRunId: undefined },
      expect.anything(),
    );

    await service.list({});
    expect(proposals.list).toHaveBeenLastCalledWith(
      { statuses: undefined, sourceRunId: undefined },
      expect.anything(),
    );
  });
});

describe('LessonProposalService.undo on a lesson that changed an agent note by itself', () => {
  const REFINED = JSON.stringify({
    kind: 'refined',
    rev: 3,
    previous: { title: 'Old title', body: 'Old body' },
  });

  function autoApplied(record: string): LessonProposal {
    return proposal({
      status: 'saved',
      resultRef: 'm7',
      dedup: JSON.stringify({ verdict: 'refines', handle: 'm7' }),
      autoApplied: record,
    });
  }

  it('puts the note’s old text back at the rev the lesson left, and marks the lesson undone', async () => {
    const row = autoApplied(REFINED);
    const { service, memory, rows } = build(row);

    const wire = await service.undo('lp-1');

    expect(memory.restoreText).toHaveBeenCalledWith('mem-7', 3, {
      title: 'Old title',
      body: 'Old body',
    });
    expect(memory.setStatus).not.toHaveBeenCalled();
    expect(wire.status).toBe('undone');
    expect(rows.write).toHaveBeenCalledWith(
      'src',
      expect.objectContaining({
        payload: expect.objectContaining({ status: 'undone' }),
      }),
    );
  });

  it('takes a note it moved into the memory index back out', async () => {
    const row = autoApplied(JSON.stringify({ kind: 'indexed', rev: 3 }));
    const { service, memory } = build(row);

    await service.undo('lp-1');

    expect(memory.setIndexed).toHaveBeenCalledWith(
      { kind: 'user' },
      'mem-7',
      false,
    );
    expect(memory.restoreText).not.toHaveBeenCalled();
  });

  it('refuses with 409 LESSON_ENTRY_CHANGED once the note changed after the lesson, leaving both as they are', async () => {
    const row = autoApplied(REFINED);
    const { service, memory, rows } = build(row, undefined, {
      ...FILED_ENTRY,
      rev: 4,
    });

    await expect(service.undo('lp-1')).rejects.toMatchObject({
      errorCode: 'LESSON_ENTRY_CHANGED',
      message: expect.stringContaining('after the lesson updated it'),
    });
    expect(memory.restoreText).not.toHaveBeenCalled();
    expect(row.status).toBe('saved');
    expect(rows.write).not.toHaveBeenCalled();
  });

  it('says the lesson moved the note into the index, not that it updated it, when refusing to undo that', async () => {
    const row = autoApplied(JSON.stringify({ kind: 'indexed', rev: 3 }));
    const { service, memory } = build(row, undefined, {
      ...FILED_ENTRY,
      rev: 4,
    });

    const refusal = service.undo('lp-1');

    await expect(refusal).rejects.toMatchObject({
      errorCode: 'LESSON_ENTRY_CHANGED',
      message: expect.stringContaining(
        'after the lesson moved it into the memory index',
      ),
    });
    await expect(refusal).rejects.not.toMatchObject({
      message: expect.stringContaining('updated it'),
    });
    expect(memory.setIndexed).not.toHaveBeenCalled();
  });

  it('reads as undoable on the wire, but refuses Edit', async () => {
    const row = autoApplied(REFINED);
    const { service, memory, proposals } = build(row);
    proposals.list.mockResolvedValueOnce([row]);

    const [wire] = await service.list({});
    expect(wire).toMatchObject({ undoable: true });
    await expect(
      service.edit('lp-1', { title: 't', rule: 'r' }),
    ).rejects.toMatchObject({ errorCode: 'LESSON_NOT_FILED' });
    expect(memory.edit).not.toHaveBeenCalled();
  });
});

describe('LessonProposalService.undo on a lesson saved outside memory', () => {
  it('refuses to undo a lesson saved to project instructions, with 409 LESSON_NOT_FILED, touching nothing', async () => {
    const row = proposal({
      status: 'saved',
      resultRef: 'p1',
      target: JSON.stringify(PROJECT_TARGET),
    });
    const { service, memory, rows } = build(row);

    await expect(service.undo('lp-1')).rejects.toMatchObject({
      errorCode: 'LESSON_NOT_FILED',
    });
    expect(memory.setStatus).not.toHaveBeenCalled();
    expect(rows.write).not.toHaveBeenCalled();
    expect(row.status).toBe('saved');
  });
});

describe('lesson proposal helpers', () => {
  it('turns a rule into one instructions line, its line breaks folded', () => {
    expect(ruleLine('  Use pnpm\n   not npm. ')).toBe('- Use pnpm not npm.');
  });

  it('appends the line to the Lessons block, and starts the block when it is missing or empty', () => {
    const notes = { id: 'notes', title: 'Notes', text: 'Use pnpm.' };

    expect(withLessonLine([notes], '- A')).toEqual([
      notes,
      { id: 'lessons', title: 'Lessons', text: '- A' },
    ]);
    expect(
      withLessonLine(
        [notes, { id: 'lessons', title: 'Lessons', text: '- A\n' }],
        '- B',
      ),
    ).toEqual([notes, { id: 'lessons', title: 'Lessons', text: '- A\n- B' }]);
    expect(
      withLessonLine([{ id: 'lessons', title: 'Lessons', text: '' }], '- B'),
    ).toEqual([{ id: 'lessons', title: 'Lessons', text: '- B' }]);
  });

  it('moves up only a memory lesson broken again, and always into the memory index', () => {
    const broken = {
      dedup: JSON.stringify({ verdict: 'broken_again', handle: 'm7' }),
      target: JSON.stringify(TARGET_PROJECT),
    };

    expect(moveUpOf(broken)).toBe('memory_index');
    expect(
      moveUpOf({
        ...broken,
        dedup: JSON.stringify({ verdict: 'refines', handle: 'm7' }),
      }),
    ).toBeNull();
    expect(
      moveUpOf({
        ...broken,
        dedup: JSON.stringify({ verdict: 'broken_again', handle: null }),
      }),
    ).toBeNull();
    expect(
      moveUpOf({
        ...broken,
        target: JSON.stringify(PROJECT_TARGET),
      }),
    ).toBeNull();
  });

  it('reads the places a row stored, and reads an older row off its own project and team columns', () => {
    const places = { project: true, team: false, projectId: 'p1', members: [] };

    expect(
      placesOf({
        places: JSON.stringify(places),
        projectId: 'p1',
        teamSlug: null,
      }),
    ).toEqual(places);
    expect(
      placesOf({ places: null, projectId: 'p1', teamSlug: 'team-a' }),
    ).toEqual({
      project: true,
      team: true,
      projectId: 'p1',
      members: [],
    });
  });
});

describe('LessonProposalService.reflectionFacts for the check', () => {
  it('serves a lessons_check run with its agent, model and effort', async () => {
    const { service, runDao } = build(null);
    runDao.getById.mockResolvedValueOnce({
      id: 'chk',
      analysisPurpose: 'lessons_check',
      agentKind: 'codex',
      model: 'gpt-5',
      effort: 'low',
      status: 'running',
      createdAt: new Date('2026-11-12T10:00:00.000Z'),
    } as never);

    expect(await service.reflectionFacts('chk')).toMatchObject({
      reflectionRunId: 'chk',
      agentKind: 'codex',
      model: 'gpt-5',
      effort: 'low',
      working: true,
    });
  });
});

describe('LessonProposalService wire: a refined entry in another scope', () => {
  const GLOBAL_TARGET = JSON.stringify({
    kind: 'memory',
    scope: 'global',
    type: 'feedback',
  });
  const refines = JSON.stringify({ verdict: 'refines', handle: 'm7' });
  const brokenAgain = JSON.stringify({ verdict: 'broken_again', handle: 'm7' });

  async function wireOf(
    row: LessonProposal,
    entry: Record<string, unknown> | null,
  ) {
    const f = build(null, undefined, entry);
    f.proposals.list.mockResolvedValueOnce([row]);
    const [wire] = await f.service.list({});
    return wire!;
  }

  it('flags a waiting lesson aimed at global memory that refines a project entry, so the card offers no Update rule that would be refused', async () => {
    const wire = await wireOf(
      proposal({ target: GLOBAL_TARGET, dedup: refines }),
      FILED_ENTRY,
    );

    expect(wire.entryOtherScope).toBe(true);
  });

  it('flags the other direction too: a project lesson that refines a global entry', async () => {
    const wire = await wireOf(proposal({ dedup: refines }), {
      ...FILED_ENTRY,
      projectId: null,
    });

    expect(wire.entryOtherScope).toBe(true);
  });

  it('does not flag a lesson whose entry is filed where the lesson aims', async () => {
    const wire = await wireOf(proposal({ dedup: refines }), FILED_ENTRY);

    expect(wire.entryOtherScope).toBe(false);
  });

  it('does not flag a new lesson, a decided one or one whose entry is gone', async () => {
    const aimedAtGlobal = { target: GLOBAL_TARGET };
    const fresh = await wireOf(
      proposal({
        ...aimedAtGlobal,
        dedup: JSON.stringify({ verdict: 'new', handle: null }),
      }),
      FILED_ENTRY,
    );
    const decided = await wireOf(
      proposal({
        ...aimedAtGlobal,
        dedup: refines,
        status: 'saved',
        resultRef: 'm7',
      }),
      FILED_ENTRY,
    );
    const gone = await wireOf(
      proposal({ ...aimedAtGlobal, dedup: refines }),
      null,
    );

    expect([fresh, decided, gone].map((wire) => wire.entryOtherScope)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('offers no Move up for a rule broken again whose entry is filed in another scope, since Move up would be refused', async () => {
    const elsewhere = await wireOf(
      proposal({ target: GLOBAL_TARGET, dedup: brokenAgain }),
      { ...FILED_ENTRY, indexed: false },
    );
    const here = await wireOf(proposal({ dedup: brokenAgain }), {
      ...FILED_ENTRY,
      indexed: false,
    });

    expect([elsewhere.moveUp, elsewhere.entryOtherScope]).toEqual([null, true]);
    expect([here.moveUp, here.entryOtherScope]).toEqual([
      'memory_index',
      false,
    ]);
  });
});
