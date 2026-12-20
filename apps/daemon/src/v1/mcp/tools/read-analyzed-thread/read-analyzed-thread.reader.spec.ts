import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { freshVocabularyStore } from '../../../agents/adapters/__tests__/fresh-vocabulary-store';
import { ClaudeAdapter } from '../../../agents/adapters/claude/claude.adapter';
import { CodexAdapter } from '../../../agents/adapters/codex/codex.adapter';
import { CursorAcpAdapter } from '../../../agents/adapters/cursor-acp/cursor-acp.adapter';
import { HISTORY_RESULT_PREFACE } from '../../../agents/chat.types';
import type { ItemDao } from '../../../agents/dao/item.dao';
import { AgentAdapterRegistry } from '../../../agents/services/agent-adapter.registry';
import { AnalysisBroker } from '../../../agents/services/analysis.broker';
import {
  LIFECYCLE_READ_MARGIN_MS,
  PAGE_BYTES,
  type ThreadReaderService,
} from '../../../agents/services/thread-reader.service';
import { analysedSourceOf } from '../../../agents/utils/analysed-runs';
import {
  clearSecrets,
  registerSecret,
} from '../../../diagnostics/utils/redact';
import type { TeamHistoryService } from '../../../stats/services/team-history.service';
import type { SystemAnalysisHistoryService } from '../../../system-analysis/services/system-analysis-history.service';
import { member, teamOf } from '../../../teams/__tests__/team-builders';
import { InstructionSizesService } from '../../../teams/services/instruction-sizes.service';
import type { TeamChangeService } from '../../../teams/services/team-change.service';
import { TeamInstructionReviewService } from '../../../teams/services/team-instruction-review.service';
import { TeamStoreService } from '../../../teams/services/team-store.service';
import type { Team } from '../../../teams/teams.types';
import { teamTextFields } from '../../../teams/utils/team-text-fields';
import type { McpCallContext } from '../../mcp.types';
import {
  analyzedThreadResultText,
  readAnalyzedThreadArgs,
} from './read-analyzed-thread.reader';
import { ReadAnalyzedThreadTool } from './read-analyzed-thread.tool';

const CONTEXT = {
  runId: 'analysis',
  memberId: 'agent',
  conversationId: null,
  caller: 'agent',
  requestId: 1,
} as McpCallContext;

const SECRET = 'ghp_0123456789abcdefghij';

const TEAM = {
  slug: 'dev-team',
  snapshot: null,
  baseSnapshot: null,
  overlaySnapshot: null,
  instructions: null,
};

function tool(
  reader: Partial<ThreadReaderService>,
  teams: Partial<TeamChangeService> = {},
  installed = true,
  history: Partial<TeamHistoryService> = {},
  teamRuns: string[] | null = null,
  systemHistory: Partial<SystemAnalysisHistoryService> = {},
  systemRuns: string[] | null = null,
  teamText: Partial<TeamInstructionReviewService> = {},
) {
  const analysis = new AnalysisBroker();
  if (installed) {
    analysis.register('analysis', 'agent', {
      turn: {
        analysisRunId: 'analysis',
        sourceRunId: 'source',
        snapshotSeq: 9,
        sourceWorking: true,
        ...(systemRuns === null
          ? {}
          : {
              purpose: 'system' as const,
              system: {
                runs: systemRuns.map((runId) => ({
                  runId,
                  snapshotSeq: 9,
                  working: false,
                })),
              },
            }),
        ...(teamRuns === null
          ? {}
          : {
              team: {
                slug: 'dev-team',
                runs: teamRuns.map((runId) => ({
                  runId,
                  snapshotSeq: 9,
                  working: false,
                })),
              },
            }),
      },
      report: () => Promise.reject(new Error('unused')),
      mark: () => Promise.reject(new Error('unused')),
    });
  }
  return new ReadAnalyzedThreadTool(
    analysis,
    {
      readSourceOf: (turn, runId) =>
        Promise.resolve(analysedSourceOf(turn, runId)),
      readDeadline: (startedAt: number) => startedAt + 60_000,
      ...reader,
    } as ThreadReaderService,
    teams as TeamChangeService,
    history as TeamHistoryService,
    systemHistory as SystemAnalysisHistoryService,
    teamText as TeamInstructionReviewService,
  );
}

function historyReader(history: unknown, runIds: string[] | null = ['newest']) {
  return tool(
    { analysedTeamOf: () => Promise.resolve(TEAM) },
    {},
    true,
    {
      read: () =>
        Promise.resolve(
          history as Awaited<ReturnType<TeamHistoryService['read']>>,
        ),
    },
    runIds,
  );
}

function textOf(result: { content: { text: string }[] }): string {
  return result.content[0]!.text;
}

function pageOf(text: string): Record<string, unknown> {
  return JSON.parse(text.slice(text.indexOf('\n') + 1)) as Record<
    string,
    unknown
  >;
}

function longHistory(count: number): Record<string, unknown> {
  return {
    team: 'dev-team',
    summary: { runs: 1 },
    versions: Array.from({ length: count }, (_, index) => ({
      version: {
        version: `hash-${index + 1}`,
        number: index + 1,
        current: index + 1 === count,
      },
      changes: {
        added: 1,
        removed: 0,
        diff: `+ line ${index}\n`.repeat(20),
      },
      note: index === 7 ? `token ${SECRET} in the note` : 'n'.repeat(2_000),
    })),
    changeLog: [],
    recommendations: [],
    members: [],
  };
}

afterEach(() => {
  clearSecrets();
});

describe('readAnalyzedThreadArgs', () => {
  it('refuses an unknown view and a misspelt field rather than widening the read', () => {
    expect(readAnalyzedThreadArgs({ view: 'everything' }).ok).toBe(false);
    expect(readAnalyzedThreadArgs({ view: 'items', after_seq: 4 }).ok).toBe(
      false,
    );
    expect(readAnalyzedThreadArgs({ view: 'items', afterSeq: null })).toEqual({
      ok: true,
      query: { view: 'items' },
    });
  });

  it('accepts a history section with its version and part, and refuses a section it does not name', () => {
    expect(
      readAnalyzedThreadArgs({
        view: 'history',
        section: 'diff',
        version: 2,
        part: 0,
      }),
    ).toEqual({
      ok: true,
      query: { view: 'history', section: 'diff', version: 2, part: 0 },
    });
    expect(
      readAnalyzedThreadArgs({
        view: 'history',
        section: 'diff',
        version: 'hash-2',
      }).ok,
    ).toBe(true);
    expect(
      readAnalyzedThreadArgs({ view: 'history', section: 'everything' }).ok,
    ).toBe(false);
  });

  it('takes role user or assistant on items and refuses any other role rather than reading every row', () => {
    expect(
      readAnalyzedThreadArgs({
        view: 'items',
        kinds: ['message'],
        role: 'user',
      }),
    ).toEqual({
      ok: true,
      query: { view: 'items', kinds: ['message'], role: 'user' },
    });
    expect(
      readAnalyzedThreadArgs({ view: 'items', role: 'assistant' }).ok,
    ).toBe(true);
    expect(readAnalyzedThreadArgs({ view: 'items', role: 'system' }).ok).toBe(
      false,
    );
  });
});

describe('ReadAnalyzedThreadTool', () => {
  it('reads only the source the broker scoped it to, up to the snapshot', async () => {
    const asked: unknown[] = [];
    const result = await tool({
      read: (source, query) => {
        asked.push({ source, query });
        return Promise.resolve({ items: [] });
      },
    }).call('read_analyzed_thread', { view: 'items' }, CONTEXT);

    expect(asked).toEqual([
      {
        source: {
          analysisRunId: 'analysis',
          sourceRunId: 'source',
          snapshotSeq: 9,
          sourceWorking: true,
        },
        query: { view: 'items' },
      },
    ]);
    expect(textOf(result).startsWith(HISTORY_RESULT_PREFACE)).toBe(true);
  });

  it('masks a registered secret anywhere in the page', async () => {
    registerSecret(SECRET, 'github token');

    const result = await tool({
      read: () => Promise.resolve({ text: `pushed with ${SECRET}` }),
    }).call('read_analyzed_thread', { view: 'item', seq: 1 }, CONTEXT);

    expect(textOf(result)).not.toContain(SECRET);
  });

  it('answers the team view with the hash and diff, paged when it is long', async () => {
    const roles = 'r'.repeat(PAGE_BYTES * 2);
    const teams = {
      describe: (slug: string) =>
        Promise.resolve({
          slug,
          hash: 'abc123',
          team: { name: 'Dev Team', role: roles },
          changedSinceThisRun: { identical: true },
        }),
    };
    const reader = {
      analysedTeamOf: () => Promise.resolve(TEAM),
    };

    const first = textOf(
      await tool(reader, teams).call(
        'read_analyzed_thread',
        { view: 'team' },
        CONTEXT,
      ),
    );

    expect(Buffer.byteLength(first)).toBeLessThanOrEqual(PAGE_BYTES + 200);
    const page = JSON.parse(first.slice(first.indexOf('\n') + 1)) as {
      text: string;
      next: { offset: number };
    };
    expect(page.text).toContain('"hash":"abc123"');
    expect(page.next.offset).toBeGreaterThan(0);
  });

  it("measures the team view's instructions with what the run itself was composed with", async () => {
    const instructions = {
      customInstructions: 'MINE',
      projectInstructions: 'PROJECT',
      replyLanguage: 'Russian',
      taskInstructions: 'CARD',
      memoryIndex: 'INDEX',
      knowledgeIndex: 'DOCS',
    };
    const describeTeam = vi.fn<TeamChangeService['describe']>(() =>
      Promise.resolve({ slug: 'dev-team' }),
    );

    await tool(
      {
        analysedTeamOf: () =>
          Promise.resolve({
            slug: 'dev-team',
            snapshot: 'name: Team',
            baseSnapshot: 'name: Base',
            overlaySnapshot: null,
            instructions,
          }),
      },
      { describe: describeTeam },
    ).call('read_analyzed_thread', { view: 'team' }, CONTEXT);

    expect(describeTeam).toHaveBeenCalledWith(
      'dev-team',
      'name: Team',
      instructions,
      'name: Base',
      { snapshot: null, projectId: null },
    );
  });

  it('tells a plain chat analysis there is no team', async () => {
    const result = await tool({
      analysedTeamOf: () => Promise.resolve(null),
    }).call('read_analyzed_thread', { view: 'team' }, CONTEXT);

    expect(textOf(result)).toContain('NOT_A_TEAM');
  });

  it('refuses a team view of a run the analysis does not read, reading nothing', async () => {
    const analysedTeamOf = vi.fn(() => Promise.resolve(TEAM));

    const result = await tool({ analysedTeamOf }).call(
      'read_analyzed_thread',
      { view: 'team', runId: 'other-run' },
      CONTEXT,
    );

    expect(textOf(result)).toContain('NOT_ANALYSED');
    expect(analysedTeamOf).not.toHaveBeenCalled();
  });

  it("answers a system analysis's history with every earlier system item, masked, never the team history", async () => {
    registerSecret(SECRET, 'github token');
    const teamRead = vi.fn<TeamHistoryService['read']>();
    const systemRead = vi.fn<SystemAnalysisHistoryService['read']>(() =>
      Promise.resolve({
        analyses: 1,
        items: [
          {
            chatRunId: 'earlier',
            cardSeq: 4,
            filedAt: '2026-11-01T00:00:00.000Z',
            id: 'G-1',
            target: 'geniro',
            location: 'flag_issue',
            title: 'Fix the flag tool',
            rootCause: `leaked ${SECRET}`,
            status: 'applied',
            note: null,
            applyAction: 'filed',
            card: { taskId: 'task-1', column: 'todo', deleted: false },
          },
        ],
      }),
    );

    const page = textOf(
      await tool(
        { analysedTeamOf: () => Promise.resolve(null) },
        {},
        true,
        { read: teamRead },
        null,
        { read: systemRead },
        ['a', 'b'],
      ).call('read_analyzed_thread', { view: 'history' }, CONTEXT),
    );

    expect(systemRead).toHaveBeenCalledWith('analysis');
    expect(teamRead).not.toHaveBeenCalled();
    expect(page).not.toContain(SECRET);
    expect(pageOf(page)).toMatchObject({
      items: [
        {
          id: 'G-1',
          applyAction: 'filed',
          card: { taskId: 'task-1', column: 'todo' },
        },
      ],
    });
  });

  it("answers a bare history view with the summary, not the records, scoped to the analysis's runs and naming its own chat", async () => {
    registerSecret(SECRET, 'github token');
    const read = vi.fn<TeamHistoryService['read']>(() =>
      Promise.resolve({
        team: 'dev-team',
        changeLog: [{ reason: `${SECRET}`.padEnd(PAGE_BYTES * 2, 'x') }],
      } as unknown as Awaited<ReturnType<TeamHistoryService['read']>>),
    );
    const reading = tool(
      { analysedTeamOf: () => Promise.resolve(TEAM) },
      {},
      true,
      { read },
      ['newest', 'older'],
    );

    const bare = textOf(
      await reading.call('read_analyzed_thread', { view: 'history' }, CONTEXT),
    );

    expect(read).toHaveBeenCalledWith('dev-team', {
      analysedRunIds: ['newest', 'older'],
      readerRunId: 'analysis',
    });
    expect(bare.startsWith(HISTORY_RESULT_PREFACE)).toBe(true);
    expect(bare).not.toContain(SECRET);
    expect(bare).not.toContain('x'.repeat(1_000));
    expect(Buffer.byteLength(bare)).toBeLessThanOrEqual(PAGE_BYTES + 200);
    const summary = pageOf(bare);
    expect(summary.sections).toMatchObject({ changeLog: { records: 1 } });
    expect(
      (summary.sections as { changeLog: { bytes: number } }).changeLog.bytes,
    ).toBeGreaterThan(PAGE_BYTES);
    expect(summary.next).toEqual({ section: 'versions', offset: 0 });
  });

  it('answers a history offset with the old chunk of the whole answer, and a history that fits one page whole', async () => {
    const reading = historyReader({
      team: 'dev-team',
      changeLog: [{ reason: 'x'.repeat(PAGE_BYTES * 2) }],
    });

    const chunk = pageOf(
      textOf(
        await reading.call(
          'read_analyzed_thread',
          { view: 'history', offset: 1 },
          CONTEXT,
        ),
      ),
    );
    expect(chunk.offset).toBe(1);
    expect(chunk.text).toMatch(/^"team":"dev-team"/);

    const whole = pageOf(
      textOf(
        await historyReader({ team: 'dev-team', changeLog: [] }).call(
          'read_analyzed_thread',
          { view: 'history' },
          CONTEXT,
        ),
      ),
    );
    expect(whole).toEqual({
      pageKind: 'value',
      team: 'dev-team',
      changeLog: [],
    });
  });

  it('marks what each history page holds: a summary value, a section of records, the JSON parts of one long record or old offset, and the plain-text parts of a diff', async () => {
    const big = {
      version: { version: 'hash-2', number: 2, current: false },
      changes: { added: 1, removed: 0, diff: 'z\n'.repeat(PAGE_BYTES) },
      note: 'b'.repeat(PAGE_BYTES * 2),
    };
    const reading = historyReader({
      team: 'dev-team',
      versions: [
        { version: { version: 'hash-1', number: 1, current: false } },
        big,
      ],
      changeLog: [],
      recommendations: [],
      members: [],
    });
    const read = async (query: Record<string, unknown>) =>
      pageOf(
        textOf(
          await reading.call(
            'read_analyzed_thread',
            { view: 'history', ...query },
            CONTEXT,
          ),
        ),
      );
    const partsOf = async (query: Record<string, unknown>) => {
      const pages = [await read(query)];
      while (pages.at(-1)!.lastPart !== true && pages.length < 50) {
        pages.push(
          await read({
            ...query,
            ...(pages.at(-1)!.next as Record<string, unknown>),
          }),
        );
      }
      return pages;
    };

    expect((await read({})).pageKind).toBe('value');
    expect(await read({ section: 'versions', offset: 0 })).toMatchObject({
      pageKind: 'records',
      next: { section: 'versions', offset: 1 },
    });

    const record = await partsOf({ section: 'versions', offset: 1, part: 0 });
    expect(record.length).toBeGreaterThan(1);
    expect(record.map((page) => page.pageKind)).toEqual(
      record.map(() => 'jsonChunk'),
    );
    expect(record.map((page) => page.lastPart)).toEqual([
      ...record.slice(1).map(() => false),
      true,
    ]);
    expect(
      JSON.parse(record.map((page) => page.text as string).join('')),
    ).toEqual({ ...big, changes: { added: 1, removed: 0 } });

    const diff = await partsOf({ section: 'diff', version: 2 });
    expect(diff.length).toBeGreaterThan(1);
    expect(new Set(diff.map((page) => page.pageKind))).toEqual(
      new Set(['textChunk']),
    );
    expect(diff.map((page) => page.text as string).join('')).toBe(
      big.changes.diff,
    );

    const old = await partsOf({ offset: 1 });
    expect(new Set(old.map((page) => page.pageKind))).toEqual(
      new Set(['jsonChunk']),
    );
    expect(old.at(-1)!.lastPart).toBe(true);
  });

  it('answers a long history section by section, each page parsing alone within a page, every record once and in order, masked', async () => {
    registerSecret(SECRET, 'github token');
    const reading = historyReader(longHistory(40));

    const bare = pageOf(
      textOf(
        await reading.call(
          'read_analyzed_thread',
          { view: 'history' },
          CONTEXT,
        ),
      ),
    );
    expect(bare.sections).toMatchObject({
      versions: { records: 40 },
      diffs: { versions: 40 },
    });

    const records: Record<string, unknown>[] = [];
    let pages = 0;
    let query: Record<string, unknown> | null = {
      view: 'history',
      section: 'versions',
      offset: 0,
    };
    for (let guard = 0; query !== null && guard < 100; guard += 1) {
      const text = textOf(
        await reading.call('read_analyzed_thread', query, CONTEXT),
      );
      expect(Buffer.byteLength(text)).toBeLessThanOrEqual(PAGE_BYTES + 200);
      const page = pageOf(text);
      pages += 1;
      records.push(...(page.records as Record<string, unknown>[]));
      query =
        page.next === null
          ? null
          : { view: 'history', ...(page.next as Record<string, unknown>) };
    }

    expect(pages).toBeGreaterThan(1);
    expect(
      records.map((record) => (record.version as { number: number }).number),
    ).toEqual(Array.from({ length: 40 }, (_, index) => index + 1));
    expect(JSON.stringify(records)).not.toContain(SECRET);
    expect(records[0]!.changes).toEqual({ added: 1, removed: 0 });
  });

  it('answers a record longer than a page in parts that join back to it, and the page after continues at the next record', async () => {
    const big = {
      version: { version: 'hash-2', number: 2, current: false },
      note: 'b'.repeat(PAGE_BYTES * 2),
    };
    const reading = historyReader({
      team: 'dev-team',
      versions: [
        {
          version: { version: 'hash-1', number: 1, current: false },
          note: 'a',
        },
        big,
        { version: { version: 'hash-3', number: 3, current: true }, note: 'c' },
      ],
      changeLog: [],
      recommendations: [],
      members: [],
    });

    const first = pageOf(
      textOf(
        await reading.call(
          'read_analyzed_thread',
          { view: 'history', section: 'versions', offset: 0 },
          CONTEXT,
        ),
      ),
    );
    expect(first.records).toHaveLength(1);
    expect(first.next).toEqual({ section: 'versions', offset: 1 });

    const texts: string[] = [];
    let after: unknown = null;
    let query: Record<string, unknown> | null = {
      view: 'history',
      section: 'versions',
      offset: 1,
      part: 0,
    };
    while (query !== null) {
      const page = pageOf(
        textOf(await reading.call('read_analyzed_thread', query, CONTEXT)),
      );
      texts.push(page.text as string);
      const next = page.next as {
        section: string;
        offset: number;
        part?: number;
      } | null;
      if (next === null) {
        break;
      }
      if (next.part === undefined) {
        after = next;
        break;
      }
      query = { view: 'history', ...next };
    }

    expect(texts.length).toBeGreaterThan(1);
    expect(JSON.parse(texts.join(''))).toEqual(big);
    expect(after).toEqual({ section: 'versions', offset: 2 });

    const last = pageOf(
      textOf(
        await reading.call(
          'read_analyzed_thread',
          { view: 'history', section: 'versions', offset: 2 },
          CONTEXT,
        ),
      ),
    );
    expect(last.records).toEqual([
      { version: { version: 'hash-3', number: 3, current: true }, note: 'c' },
    ]);
    expect(last.next).toBeNull();
  });

  it('answers a version diff by its number or its hash, and cuts a long diff on line breaks so the pages join back to it', async () => {
    const diff = `${Array.from({ length: 1_000 }, (_, index) => `line ${index} ${'d'.repeat(70)}`).join('\n')}\n`;
    const reading = historyReader({
      team: 'dev-team',
      versions: [
        {
          version: { version: 'hash-1', number: 1, current: false },
          changes: { added: 3, removed: 1, diff: 'small diff\n' },
        },
        {
          version: { version: 'hash-2', number: 2, current: false },
          changes: { added: 1_000, removed: 0, diff },
        },
        {
          version: { version: 'hash-3', number: 3, current: true },
          changes: null,
        },
        {
          version: { version: 'hash-4', number: 4, current: true },
          changes: { added: 1, removed: 1, diff: 'z'.repeat(PAGE_BYTES * 2) },
        },
      ],
      changeLog: [],
      recommendations: [],
      members: [],
    });
    const diffQuery = (version: number | string, offset = 0) => ({
      view: 'history',
      section: 'diff',
      version,
      offset,
    });

    const byNumber = pageOf(
      textOf(await reading.call('read_analyzed_thread', diffQuery(1), CONTEXT)),
    );
    const byHash = pageOf(
      textOf(
        await reading.call(
          'read_analyzed_thread',
          diffQuery('hash-1'),
          CONTEXT,
        ),
      ),
    );
    expect(byNumber).toMatchObject({
      version: { version: 'hash-1', number: 1, current: false },
      added: 3,
      removed: 1,
      text: 'small diff\n',
      next: null,
    });
    expect(byHash).toEqual(byNumber);

    const texts: string[] = [];
    let query: Record<string, unknown> | null = diffQuery(2);
    for (let guard = 0; query !== null && guard < 100; guard += 1) {
      const text = textOf(
        await reading.call('read_analyzed_thread', query, CONTEXT),
      );
      expect(Buffer.byteLength(text)).toBeLessThanOrEqual(PAGE_BYTES + 200);
      const page = pageOf(text);
      texts.push(page.text as string);
      query =
        page.next === null
          ? null
          : { view: 'history', ...(page.next as Record<string, unknown>) };
      if (query !== null) {
        expect((page.text as string).endsWith('\n')).toBe(true);
      }
    }
    expect(texts.length).toBeGreaterThan(1);
    expect(texts.join('')).toBe(diff);

    expect(
      pageOf(
        textOf(
          await reading.call(
            'read_analyzed_thread',
            { view: 'history', section: 'diff' },
            CONTEXT,
          ),
        ),
      ).error,
    ).toBe('INVALID_ARGS');
    expect(
      pageOf(
        textOf(
          await reading.call('read_analyzed_thread', diffQuery(99), CONTEXT),
        ),
      ).error,
    ).toBe('UNKNOWN_VERSION');

    const noDiff = pageOf(
      textOf(await reading.call('read_analyzed_thread', diffQuery(3), CONTEXT)),
    );
    expect(noDiff.next).toBeNull();
    expect(typeof noDiff.note).toBe('string');
    expect(noDiff.text).toBeUndefined();

    const oneLine: string[] = [];
    let line: Record<string, unknown> | null = diffQuery(4);
    for (let guard = 0; line !== null && guard < 100; guard += 1) {
      const page = pageOf(
        textOf(await reading.call('read_analyzed_thread', line, CONTEXT)),
      );
      oneLine.push(page.text as string);
      line =
        page.next === null
          ? null
          : { view: 'history', ...(page.next as Record<string, unknown>) };
    }
    expect(oneLine.length).toBeGreaterThan(1);
    expect(oneLine.join('')).toBe('z'.repeat(PAGE_BYTES * 2));
  });

  it("answers the spend view from the team's ledgers over the analysis's runs, masked", async () => {
    registerSecret(SECRET, 'github token');
    const spend = vi.fn<TeamHistoryService['spend']>(() =>
      Promise.resolve({
        team: 'dev-team',
        note: `pushed with ${SECRET}`,
      } as unknown as Awaited<ReturnType<TeamHistoryService['spend']>>),
    );

    const result = await tool(
      { analysedTeamOf: () => Promise.resolve(TEAM) },
      {},
      true,
      { spend },
      ['newest', 'older'],
    ).call('read_analyzed_thread', { view: 'spend' }, CONTEXT);

    expect(spend).toHaveBeenCalledWith('dev-team', {
      analysedRunIds: ['newest', 'older'],
    });
    expect(textOf(result)).not.toContain(SECRET);
    expect(pageOf(textOf(result))).toMatchObject({ team: 'dev-team' });
  });

  it('answers a long spend with its windows and each breakdown’s size, then each breakdown a page at a time', async () => {
    const group = (index: number) => ({
      member: `m${index}`,
      all: { costUsd: index, note: 'n'.repeat(900) },
      last30Days: null,
    });
    const answer = {
      team: 'dev-team',
      windows: [{ window: 'all', costUsd: 1 }],
      byProject: [],
      byMember: Array.from({ length: 60 }, (_, index) => group(index)),
      byModel: [],
      next: 'prose',
    };
    const reading = tool(
      { analysedTeamOf: () => Promise.resolve(TEAM) },
      {},
      true,
      {
        spend: () =>
          Promise.resolve(
            answer as unknown as Awaited<
              ReturnType<TeamHistoryService['spend']>
            >,
          ),
      },
      ['newest'],
    );

    const bare = pageOf(
      textOf(
        await reading.call('read_analyzed_thread', { view: 'spend' }, CONTEXT),
      ),
    );
    expect(bare.windows).toEqual(answer.windows);
    expect(bare).not.toHaveProperty('byMember');
    expect(bare.sections).toMatchObject({
      byMember: { records: 60 },
      byModel: { records: 0 },
    });
    expect(bare.next).toEqual({ section: 'byMember', offset: 0 });

    const members: unknown[] = [];
    let query: Record<string, unknown> | null = {
      view: 'spend',
      section: 'byMember',
      offset: 0,
    };
    let pages = 0;
    for (let guard = 0; query !== null && guard < 20; guard += 1) {
      const text = textOf(
        await reading.call('read_analyzed_thread', query, CONTEXT),
      );
      expect(Buffer.byteLength(text)).toBeLessThanOrEqual(PAGE_BYTES + 200);
      const page = pageOf(text);
      members.push(...(page.records as unknown[]));
      pages += 1;
      query =
        page.next === null
          ? null
          : { view: 'spend', ...(page.next as Record<string, unknown>) };
    }
    expect(pages).toBeGreaterThan(1);
    expect(members).toEqual(answer.byMember);
  });

  it('refuses a section of the other view, reading nothing past it', async () => {
    const spendReading = tool(
      { analysedTeamOf: () => Promise.resolve(TEAM) },
      {},
      true,
      {
        spend: () =>
          Promise.resolve({ team: 'dev-team' } as unknown as Awaited<
            ReturnType<TeamHistoryService['spend']>
          >),
      },
      ['newest'],
    );

    expect(
      pageOf(
        textOf(
          await spendReading.call(
            'read_analyzed_thread',
            { view: 'spend', section: 'versions' },
            CONTEXT,
          ),
        ),
      ).error,
    ).toBe('INVALID_ARGS');
    expect(
      pageOf(
        textOf(
          await historyReader({ team: 'dev-team' }).call(
            'read_analyzed_thread',
            { view: 'history', section: 'byMember' },
            CONTEXT,
          ),
        ),
      ).error,
    ).toBe('INVALID_ARGS');
  });

  it.each(['changeLog', 'recommendations', 'members'])(
    'pages the %s section between records',
    async (section) => {
      const records = Array.from({ length: 30 }, (_, index) => ({
        index,
        note: 'n'.repeat(1_500),
      }));
      const reading = historyReader({
        team: 'dev-team',
        versions: [],
        changeLog: [],
        recommendations: [],
        members: [],
        [section]: records,
      });

      const page = pageOf(
        textOf(
          await reading.call(
            'read_analyzed_thread',
            { view: 'history', section },
            CONTEXT,
          ),
        ),
      );

      const kept = page.records as unknown[];
      expect(kept.length).toBeLessThan(30);
      expect(kept).toEqual(records.slice(0, kept.length));
      expect(page.next).toEqual({ section, offset: kept.length });
    },
  );

  it('masks a secret a diff page would otherwise cut in two', async () => {
    registerSecret(SECRET, 'github token');
    const line = `${'d'.repeat(79)}\n`;
    const diff = `${line.repeat(270)}${'e'.repeat(90)}${SECRET}\n${line.repeat(270)}`;
    const reading = historyReader({
      team: 'dev-team',
      versions: [
        {
          version: { version: 'hash-1', number: 1, current: true },
          changes: { added: 1, removed: 0, diff },
        },
      ],
    });

    const texts: string[] = [];
    let offset: number | null = 0;
    for (let guard = 0; offset !== null && guard < 10; guard += 1) {
      const page = pageOf(
        textOf(
          await reading.call(
            'read_analyzed_thread',
            { view: 'history', section: 'diff', version: 1, offset },
            CONTEXT,
          ),
        ),
      );
      texts.push(page.text as string);
      offset = (page.next as { offset: number } | null)?.offset ?? null;
    }

    expect(texts.length).toBeGreaterThan(1);
    expect(texts.join('')).not.toContain(SECRET.slice(0, 8));
  });

  it("scopes a team thread's spend to the one thread it analyses", async () => {
    const spend = vi.fn<TeamHistoryService['spend']>(() =>
      Promise.resolve({ team: 'dev-team' } as unknown as Awaited<
        ReturnType<TeamHistoryService['spend']>
      >),
    );

    await tool({ analysedTeamOf: () => Promise.resolve(TEAM) }, {}, true, {
      spend,
    }).call('read_analyzed_thread', { view: 'spend' }, CONTEXT);

    expect(spend).toHaveBeenCalledWith('dev-team', {
      analysedRunIds: ['source'],
    });
  });

  describe('view=runs section=otherRuns', () => {
    const otherRuns = (count: number, title = 'Run') =>
      Array.from({ length: count }, (_, index) => ({
        runId: `r${index}`,
        title: `${title} ${index} ${'t'.repeat(400)}`,
        createdAt: '2026-11-01T00:00:00.000Z',
        statusNow: 'completed',
        archived: index % 2 === 0,
        costUsd: index === 0 ? null : index,
      }));

    it('pages every run outside the sample by record, each page parsing alone within a page, scoped to the sample and masked', async () => {
      registerSecret(SECRET, 'github token');
      const listed = otherRuns(150, SECRET);
      const asked = vi.fn<TeamHistoryService['otherRuns']>(() =>
        Promise.resolve(listed),
      );
      const reading = tool({}, {}, true, { otherRuns: asked }, ['newest']);
      const seen: unknown[] = [];
      let offset: number | undefined = 0;
      let pages = 0;
      while (offset !== undefined) {
        const result = await reading.call(
          'read_analyzed_thread',
          { view: 'runs', section: 'otherRuns', offset },
          CONTEXT,
        );
        const text = textOf(result);
        expect(text.startsWith(HISTORY_RESULT_PREFACE)).toBe(true);
        expect(text).not.toContain(SECRET);
        const page = pageOf(text) as {
          total: number;
          records: unknown[];
          next: { offset: number } | null;
        };
        expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(
          PAGE_BYTES,
        );
        expect(page.total).toBe(150);
        seen.push(...page.records);
        offset = page.next?.offset;
        pages += 1;
      }

      expect(pages).toBeGreaterThan(1);
      expect(seen.map((run) => (run as { runId: string }).runId)).toEqual(
        listed.map((run) => run.runId),
      );
      expect(asked).toHaveBeenCalledWith('dev-team', {
        analysedRunIds: ['newest'],
      });
    });

    it('refuses another section on view=runs, and otherRuns on view=history and view=spend', async () => {
      const otherRunsRead = vi.fn<TeamHistoryService['otherRuns']>(() =>
        Promise.resolve([]),
      );
      const reading = tool(
        { analysedTeamOf: () => Promise.resolve(TEAM) },
        {},
        true,
        {
          otherRuns: otherRunsRead,
          read: () =>
            Promise.resolve(
              longHistory(1) as unknown as Awaited<
                ReturnType<TeamHistoryService['read']>
              >,
            ),
          spend: () =>
            Promise.resolve({ team: 'dev-team' } as unknown as Awaited<
              ReturnType<TeamHistoryService['spend']>
            >),
        },
        ['newest'],
      );
      const errorOf = async (view: string, section: string) =>
        pageOf(
          textOf(
            await reading.call(
              'read_analyzed_thread',
              { view, section },
              CONTEXT,
            ),
          ),
        ).error;

      expect(await errorOf('runs', 'versions')).toBe('INVALID_ARGS');
      expect(await errorOf('history', 'otherRuns')).toBe('INVALID_ARGS');
      expect(await errorOf('history', 'toolUsage')).toBe('INVALID_ARGS');
      expect(await errorOf('spend', 'otherRuns')).toBe('INVALID_ARGS');
    });

    it('leaves a thread analysis to the reader, reading no run list, since it reads one thread', async () => {
      const otherRunsRead = vi.fn<TeamHistoryService['otherRuns']>(() =>
        Promise.resolve([]),
      );
      const read = vi.fn(() =>
        Promise.resolve({ error: 'UNSUPPORTED', message: 'one thread' }),
      );
      const result = await tool({ read }, {}, true, {
        otherRuns: otherRunsRead,
      }).call(
        'read_analyzed_thread',
        { view: 'runs', section: 'otherRuns' },
        CONTEXT,
      );

      expect(textOf(result)).toContain('UNSUPPORTED');
      expect(otherRunsRead).not.toHaveBeenCalled();
    });
  });

  it('tells a plain chat analysis it has no team spend, reading none', async () => {
    const spend = vi.fn<TeamHistoryService['spend']>();

    const result = await tool(
      { analysedTeamOf: () => Promise.resolve(null) },
      {},
      true,
      { spend },
    ).call('read_analyzed_thread', { view: 'spend' }, CONTEXT);

    expect(textOf(result)).toContain('NOT_A_TEAM');
    expect(spend).not.toHaveBeenCalled();
  });

  it('scopes a team thread’s history to the one thread it analyses', async () => {
    const read = vi.fn<TeamHistoryService['read']>(() =>
      Promise.resolve({ team: 'dev-team' } as unknown as Awaited<
        ReturnType<TeamHistoryService['read']>
      >),
    );

    await tool(
      {
        analysedTeamOf: () => Promise.resolve(TEAM),
      },
      {},
      true,
      { read },
    ).call('read_analyzed_thread', { view: 'history' }, CONTEXT);

    expect(read).toHaveBeenCalledWith('dev-team', {
      analysedRunIds: ['source'],
      readerRunId: 'analysis',
    });
  });

  it('tells a plain chat analysis it has no team history, reading none', async () => {
    const read = vi.fn<TeamHistoryService['read']>();

    const result = await tool(
      { analysedTeamOf: () => Promise.resolve(null) },
      {},
      true,
      { read },
    ).call('read_analyzed_thread', { view: 'history' }, CONTEXT);

    expect(textOf(result)).toContain('NOT_A_TEAM');
    expect(read).not.toHaveBeenCalled();
  });

  it("hands the reader the team's version numbers, so view=runs names each run's version", async () => {
    const index = { current: 'v2', numbers: new Map([['v2', 2]]) };
    const versionIndex = vi.fn(() => Promise.resolve(index));
    let handed: unknown = null;

    await tool(
      {
        read: async (_turn, _query, versions) => {
          handed = await versions?.('dev-team');
          return {};
        },
      },
      {},
      true,
      { versionIndex },
      ['newest'],
    ).call('read_analyzed_thread', { view: 'runs' }, CONTEXT);

    expect(versionIndex).toHaveBeenCalledWith('dev-team');
    expect(handed).toBe(index);
  });

  it('is not offered, and reads nothing, without an analysis turn', async () => {
    const reading = tool({}, {}, false);

    expect(
      reading.list({
        runId: 'analysis',
        memberId: 'agent',
        conversationId: null,
      }),
    ).toEqual([]);
    const result = await reading.call(
      'read_analyzed_thread',
      { view: 'overview' },
      CONTEXT,
    );
    expect(result.isError).toBe(true);
  });

  it('puts the data line in front of every answer', () => {
    expect(analyzedThreadResultText({ a: 1 })).toBe(
      `${HISTORY_RESULT_PREFACE}\n{"pageKind":"value","a":1}`,
    );
  });
});

describe('read_analyzed_thread view=instructions', () => {
  let dir: string;
  let store: TeamStoreService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-instructions-'));
    store = new TeamStoreService({ teamsDir: dir });
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function reading(
    analysedTeamOf = () => Promise.resolve<typeof TEAM | null>(TEAM),
  ) {
    const service = new TeamInstructionReviewService(
      { fork: () => ({}) } as unknown as EntityManager,
      store,
      {} as ItemDao,
      new InstructionSizesService(
        new AgentAdapterRegistry([
          new ClaudeAdapter(),
          new CursorAcpAdapter({ vocabularyStore: freshVocabularyStore() }),
          new CodexAdapter({ clientVersion: '1.0.0' }),
        ]),
      ),
    );
    return tool({ analysedTeamOf }, {}, true, {}, null, {}, null, service);
  }

  async function call(
    reader: ReadAnalyzedThreadTool,
    args: Record<string, unknown>,
  ) {
    const result = await reader.call(
      'read_analyzed_thread',
      { view: 'instructions', ...args },
      CONTEXT,
    );
    const text = textOf(result);
    const body = text.slice(text.indexOf('\n') + 1);
    return {
      page: JSON.parse(body) as Record<string, any>,
      bytes: Buffer.byteLength(body, 'utf8'),
    };
  }

  async function sectionRecords(
    reader: ReadAnalyzedThreadTool,
    section: string,
  ): Promise<{ records: any[]; largestPage: number }> {
    const records: any[] = [];
    let largestPage = 0;
    let chunked = '';
    let next: { offset: number; part?: number } | null = { offset: 0 };
    for (let pages = 0; next !== null && pages < 500; pages += 1) {
      const { page, bytes } = await call(reader, {
        section,
        offset: next.offset,
        ...(next.part === undefined ? {} : { part: next.part }),
      });
      largestPage = Math.max(largestPage, bytes);
      if (Array.isArray(page.records)) {
        records.push(...(page.records as unknown[]));
      } else {
        chunked += page.text as string;
        const goesOn =
          (page.next as { offset: number; part?: number } | null)?.part !==
          undefined;
        if (!goesOn) {
          records.push(JSON.parse(chunked));
          chunked = '';
        }
      }
      next = page.next as { offset: number; part?: number } | null;
    }
    expect(next).toBeNull();
    return { records, largestPage };
  }

  const joined = (records: { path: string; text: string }[]) => {
    const texts = new Map<string, string>();
    for (const { path, text } of records) {
      texts.set(path, (texts.get(path) ?? '') + text);
    }
    return texts;
  };

  const paragraph = (seed: number, chars: number) =>
    Array.from(
      { length: Math.ceil(chars / 70) },
      (_, line) =>
        `${seed}-${line}: keep "quoted" words, a\\backslash and a tab\there.`,
    )
      .join('\n')
      .slice(0, chars);

  const bigTeam = (): Team =>
    teamOf(
      Array.from({ length: 10 }, (_, index) =>
        member(`m${index}`, {
          role: `Role of member ${index}.`,
          instructions:
            index === 0
              ? '漢'.repeat(12_000)
              : index === 1
                ? '😀'.repeat(8_000)
                : paragraph(index, 24_000),
        }),
      ),
      {
        instructionBlocks: [
          {
            id: 'long',
            title: 'Long',
            text: 'no line end here '.repeat(1_800),
            audience: 'everyone',
          },
        ],
      },
    );

  it('answers the lists first, without the text, and names where to read it', async () => {
    await store.create(
      teamOf([member('builder', { instructions: 'Build the thing.' })]),
      'dev-team',
    );

    const { page } = await call(reading(), {});

    expect(page.texts).toBeUndefined();
    expect(page.fields).toHaveLength(1);
    expect(page.next).toEqual({ section: 'texts', offset: 0 });
    expect(page.sections.texts.records).toBe(1);
  });

  it('pages a 250 KB team, every record whole and the parts joining back to each field', async () => {
    const team = bigTeam();
    await store.create(team, 'dev-team');
    const stored = (await store.get('dev-team')).team;
    const expected = new Map(
      teamTextFields(stored).map((field) => [field.path, field.text]),
    );
    expect(
      [...expected.values()].reduce((sum, text) => sum + text.length, 0),
    ).toBeGreaterThan(200_000);

    const { records, largestPage } = await sectionRecords(reading(), 'texts');

    expect(largestPage).toBeLessThanOrEqual(PAGE_BYTES);
    const texts = joined(records);
    expect([...texts.keys()]).toEqual([...expected.keys()]);
    for (const [path, text] of expected) {
      expect(texts.get(path) === text, path).toBe(true);
    }
    expect(
      records.filter(
        (record: any) =>
          record.parts !== undefined && record.part > record.parts,
      ),
    ).toEqual([]);
  });

  it('keeps the first page of a 250 KB team within one page', async () => {
    await store.create(bigTeam(), 'dev-team');

    const { bytes } = await call(reading(), {});

    expect(bytes).toBeLessThanOrEqual(PAGE_BYTES);
  });

  it('keeps the first page of a team with many members and blocks within one page', async () => {
    await store.create(
      teamOf(
        Array.from({ length: 24 }, (_, index) =>
          member(`member-${index}`, {
            role: `Role of member ${index}.`,
            instructions: paragraph(index, 9_000),
          }),
        ),
        {
          instructionBlocks: Array.from({ length: 16 }, (_, index) => ({
            id: `block-${index}`,
            title: `Block ${index}`,
            text: paragraph(100 + index, 1_000),
            audience: 'everyone' as const,
          })),
        },
      ),
      'dev-team',
    );

    const { page, bytes } = await call(reading(), {});

    expect(page.next).toEqual({ section: 'texts', offset: 0 });
    expect(bytes).toBeLessThanOrEqual(PAGE_BYTES);
  });

  it('reads repeats by section when they do not fit the first page, missing none', async () => {
    const rules = Array.from(
      { length: 300 },
      (_, index) =>
        `Rule number ${index} is repeated in two places of this team.`,
    ).join('\n');
    await store.create(
      teamOf([
        member('a', { instructions: rules }),
        member('b', { instructions: rules }),
      ]),
      'dev-team',
    );
    const reader = reading();

    const { page, bytes } = await call(reader, {});

    expect(bytes).toBeLessThanOrEqual(PAGE_BYTES);
    expect(page.readBySection).toContain('repeats');
    expect(page.repeats).toBeUndefined();
    const { records, largestPage } = await sectionRecords(reader, 'repeats');
    expect(largestPage).toBeLessThanOrEqual(PAGE_BYTES);
    expect(records).toHaveLength(300);
    expect(records[0].paths).toEqual([
      'members/a/instructions',
      'members/b/instructions',
    ]);
  });

  it('masks a registered secret that the text parts would cut in two', async () => {
    registerSecret(SECRET, 'token');
    await store.create(
      teamOf([
        member('a', {
          instructions: `${'x'.repeat(4_990)}${SECRET}${'y'.repeat(200)}`,
        }),
      ]),
      'dev-team',
    );

    const { records } = await sectionRecords(reading(), 'texts');
    const text = joined(records).get('members/a/instructions')!;

    expect(text.includes(SECRET)).toBe(false);
    expect(text.includes('redacted')).toBe(true);
  });

  it('refuses a section the view does not have, and a plain chat has no team', async () => {
    await store.create(teamOf([member('a')]), 'dev-team');

    expect((await call(reading(), { section: 'byMember' })).page).toMatchObject(
      { error: 'INVALID_ARGS' },
    );
    expect(
      (
        await call(
          reading(() => Promise.resolve(null)),
          {},
        )
      ).page,
    ).toMatchObject({ error: 'NOT_A_TEAM' });
  });
});

describe('ReadAnalyzedThreadTool — one budget for the call', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers READ_TIME_SPENT by half the margin past the read deadline when a read is still out, and starts nothing after it', async () => {
    const start = 3_000_000;
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'Date'],
      now: start,
    });
    const otherRuns = vi.fn(
      () =>
        new Promise<never>(() => {
          setTimeout(() => undefined, 60_000);
        }),
    );
    const totalsOf = vi.fn();
    const reader = tool(
      { readDeadline: (startedAt: number) => startedAt + 100 },
      {},
      true,
      { otherRuns, totalsOf } as unknown as Partial<TeamHistoryService>,
      ['newest'],
    );

    let answeredAt: number | null = null;
    const answering = reader
      .call(
        'read_analyzed_thread',
        { view: 'runs', section: 'otherRuns' },
        CONTEXT,
      )
      .then((result) => {
        answeredAt = Date.now();
        return result;
      });
    await vi.advanceTimersByTimeAsync(10_000);
    const result = await answering;

    expect(answeredAt).toBe(start + 100 + LIFECYCLE_READ_MARGIN_MS / 2);
    expect(JSON.stringify(result)).toContain('READ_TIME_SPENT');
    expect(otherRuns).toHaveBeenCalledTimes(1);
    expect(totalsOf).not.toHaveBeenCalled();
  });
});
