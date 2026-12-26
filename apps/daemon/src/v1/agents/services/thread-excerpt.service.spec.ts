import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { clearSecrets, registerSecret } from '../../diagnostics/utils/redact';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import type { ItemKind } from '../../runs/runs.types';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import { teamSnapshotOf } from '../../teams/utils/team-snapshot';
import { tempDir } from '../__tests__/temp-dir';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { ItemCallIndexService } from './item-call-index.service';
import { ThreadExcerptService } from './thread-excerpt.service';

describe('ThreadExcerptService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let items: ItemDao;
  let runs: RunDao;
  let excerpts: ThreadExcerptService;
  let seq: number;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, NodeState],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    await orm.schema.clear();
    const em = orm.em.fork() as EntityManager;
    items = new ItemDao(em);
    runs = new RunDao(em);
    excerpts = new ThreadExcerptService(
      em,
      runs,
      items,
      new ItemCallIndexService(
        items,
        runs,
        em,
        join(tempDir('excerpt-'), 'marker'),
      ),
    );
    seq = 0;
  });

  afterEach(() => clearSecrets());

  async function row(
    kind: ItemKind,
    payload: Record<string, unknown>,
    extra: { role?: Item['role']; memberId?: string } = {},
  ): Promise<void> {
    seq += 1;
    await items.create({
      runId: 'run-1',
      seq,
      kind,
      role: extra.role ?? null,
      memberId: extra.memberId ?? null,
      payload: JSON.stringify(payload),
    });
  }

  const user = (text: string, more: Record<string, unknown> = {}) =>
    row('message', { text, ...more }, { role: 'user' });
  const agent = (
    text: string,
    more: Record<string, unknown> = {},
    memberId?: string,
  ) => row('message', { text, ...more }, { role: 'assistant', memberId });

  async function chat(): Promise<void> {
    await runs.create({
      id: 'run-1',
      status: 'completed',
      agentKind: 'claude',
    });
  }

  it('reads what both sides said and what was answered on cards, in order, and nothing else', async () => {
    registerSecret('sk-registered-secret-value', 'api key');
    await chat();
    await user('Add CSV export, key sk-registered-secret-value', {
      images: [{ id: 'a', mediaType: 'image/png' }],
    });
    await row('reasoning', { text: 'THINKING' });
    await row('tool_call', { id: 't1', name: 'Bash', input: 'STEP_INPUT' });
    await row('tool_result', { id: 't1', result: 'COMMAND_OUTPUT' });
    await agent('SUBAGENT_WORDS', { parentToolUseId: 't1' });
    await row('approval_request', {
      id: 'q1',
      questions: [
        {
          question: 'Which separator?',
          options: [{ label: 'Comma' }, { label: 'Semicolon' }],
        },
      ],
    });
    await row('approval_verdict', { id: 'q1', allow: true, answer: 'Comma' });
    await row('approval_request', {
      id: 'q2',
      questions: [{ question: 'Database password?', secret: true }],
    });
    await row('approval_verdict', { id: 'q2', allow: true, answer: 'HUNTER2' });
    await agent('Export works, see ![shot](/tmp/shot.png)');
    await row('thread_outcome', { kind: 'success', needsYou: 'Merge PR 12' });

    await expect(excerpts.read('run-1')).resolves.toEqual({
      text: [
        'User: Add CSV export, key ‹api key redacted›',
        '[picture]',
        'Assistant asked: Which separator? [Comma | Semicolon]',
        'User answered: Comma',
        'Assistant: Export works, see [picture]',
        'Left for the user: Merge PR 12',
      ].join('\n'),
      lastUserMessage: 'Add CSV export, key ‹api key redacted›\n[picture]',
    });
  });

  it('names who spoke in a team, and leaves out what members told each other', async () => {
    await runs.create({
      id: 'run-1',
      status: 'completed',
      teamId: 'crew',
      teamSnapshot: teamSnapshotOf(
        teamOf([
          member('lead', { name: 'Ada' }),
          member('dev', { name: 'Lin' }),
        ]),
      ),
    });
    await user('Ship it');
    await row(
      'call_started',
      { callId: 'call-1', callerNodeId: 'lead', calleeNodeId: 'dev' },
      { memberId: 'lead' },
    );
    await agent('CALLEE_REPORT', { callId: 'call-1' }, 'dev');
    await agent('Shipped', {}, 'lead');

    const excerpt = await excerpts.read('run-1');
    expect(excerpt?.text).toBe('User: Ship it\nAssistant (Ada): Shipped');
  });

  it('keeps the newest words within its size on a long thread', async () => {
    await chat();
    for (let turn = 1; turn <= 60; turn += 1) {
      await user(`ask ${turn} ${'u'.repeat(900)}`);
      await agent(`reply ${turn} ${'a'.repeat(1_500)}`);
    }
    await agent(`START ${'z'.repeat(9_000)} END`);

    const text = (await excerpts.read('run-1'))!.text;
    expect(text.length).toBeLessThanOrEqual(30_000);
    expect(text).toContain('Assistant: START');
    expect(text.endsWith('END')).toBe(true);
    expect(text.match(/User: ask/g)).toHaveLength(13);
    expect(text).toContain('User: ask 60 ');
    expect(text).not.toContain('User: ask 47 ');
    expect(text).toContain('Assistant: reply 60 ');
    expect(text).not.toContain('Assistant: reply 1 ');
  });

  it('stands at the newest thing said or recorded in the thread itself, by the member that spoke last', async () => {
    await chat();
    await user('Add CSV export');
    await agent('Done', {}, 'lead');
    await row('thread_outcome', { kind: 'success', needsYou: 'Merge PR 12' });
    await row('tool_call', { id: 't1', name: 'Bash', input: 'x' });
    await agent('SUBAGENT_WORDS', { parentToolUseId: 't1' });
    await expect(excerpts.standing('run-1')).resolves.toEqual({
      afterSeq: 3,
      agentSpokeLast: true,
      memberId: 'lead',
    });
  });

  it('has nothing to say before an agent has answered, or for a thread that is gone', async () => {
    await expect(excerpts.read('run-1')).resolves.toBeNull();
    await chat();
    await user('Hello');
    await expect(excerpts.read('run-1')).resolves.toBeNull();
  });
});
